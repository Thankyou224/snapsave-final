package com.snapsave

import android.app.Activity
import android.app.AlertDialog
import android.app.DatePickerDialog
import android.content.res.ColorStateList
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.View
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.Toast
import com.snapsave.databinding.ActivityMainBinding
import com.snapsave.databinding.ExpenseRowBinding
import com.snapsave.databinding.ItemRowBinding
import org.json.JSONArray
import org.json.JSONObject
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.concurrent.thread

// The whole app is one screen. "ui" holds every view of activity_main.xml, e.g. ui.store.
class MainActivity : Activity() {
    private lateinit var ui: ActivityMainBinding
    private val categoryButtons by lazy { listOf(ui.food, ui.drinks, ui.transport, ui.groceries, ui.shopping, ui.other) }

    private var month = YearMonth.now() // month shown on the screen
    private var budget = 0.0 // budget of that month
    private var date = LocalDate.now() // date picked in the form
    private var editingId = 0 // id of the expense being edited, 0 = adding a new one
    private var lastData = "" // last data drawn on the screen, so we only redraw when something changed

    // Every 2 seconds, get changes made in the other clients. This never touches the form being typed in.
    private val handler = Handler(Looper.getMainLooper())
    private val refresh = object : Runnable {
        override fun run() {
            if (Api.token != "") loadAll()
            handler.postDelayed(this, 2000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ui = ActivityMainBinding.inflate(layoutInflater)
        setContentView(ui.root)

        ui.loginBtn.setOnClickListener { login() }
        ui.registerBtn.setOnClickListener { register() }
        ui.logoutBtn.setOnClickListener { logout() }
        ui.monthText.setOnClickListener { pickMonth() }
        ui.budgetBtn.setOnClickListener { askBudget() }
        ui.dateBtn.setOnClickListener { pickDate() }
        ui.addItemBtn.setOnClickListener { addItemRow().requestFocus() }
        ui.saveBtn.setOnClickListener { saveExpense() }
        ui.cancelBtn.setOnClickListener { resetForm() }
        for (button in categoryButtons) button.setOnClickListener { selectCategory(button.text.toString()) }
        if (Api.token == "") showLogin() else showApp() // still logged in after Back + reopen
    }

    // Refresh only while the app is on the screen.
    override fun onResume() {
        super.onResume()
        handler.post(refresh)
    }

    override fun onPause() {
        super.onPause()
        handler.removeCallbacks(refresh)
    }

    // ---------- Helpers ----------
    // Android does not allow network calls on the main thread, and views may only be changed on the main thread.
    // So: run work() on a new thread, then give its result to done() on the main thread.
    // always() runs in every case: success, error or late answer.
    private fun <T> background(work: () -> T, always: () -> Unit = {}, done: (T) -> Unit) {
        val startToken = Api.token // to see if the user logged out while we were waiting
        thread {
            val result = runCatching(work) // holds the value, or the exception if work() failed
            runOnUiThread {
                always()
                if (Api.token != startToken) return@runOnUiThread // late answer for the old user: ignore it
                val error = result.exceptionOrNull()
                val offline = error != null && error !is ApiError // no answer from the server at all
                ui.offlineText.visibility = if (offline) View.VISIBLE else View.GONE
                if (error == null) done(result.getOrThrow())
                if (error is ApiError) {
                    Toast.makeText(this, error.message, Toast.LENGTH_LONG).show()
                    if (error.status == 401 && Api.token != "") showLogin() // the server restarted and forgot our token
                }
            }
        }
    }

    // 1090.0 -> "NT$1,090"
    private fun money(amount: Double) =
        "NT$" + DecimalFormat("#,##0.##", DecimalFormatSymbols(Locale.US)).format(amount)

    // 2026-12 -> "December 2026"
    private fun monthName(month: YearMonth) = month.format(DateTimeFormatter.ofPattern("MMMM yyyy", Locale.ENGLISH))

    // 2026-12-22 -> "22 Dec"
    private fun shortDate(date: LocalDate) = date.format(DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH))

    // ---------- Login / logout ----------
    private fun showLogin() {
        Api.token = ""
        // The next user must not see anything of this user.
        resetForm()
        lastData = ""
        budget = 0.0
        ui.expenseRows.removeAllViews()
        ui.spent.text = ""
        ui.budgetText.text = ""
        ui.budgetBar.progress = 0
        ui.appBox.visibility = View.GONE
        ui.loginBox.visibility = View.VISIBLE
    }

    private fun showApp() {
        resetForm()
        ui.loginBox.visibility = View.GONE
        ui.appBox.visibility = View.VISIBLE
    }

    private fun readLogin() = JSONObject()
        .put("username", ui.username.text.toString())
        .put("password", ui.password.text.toString())

    private fun register() {
        val body = readLogin()
        background({ Api.call("POST", "/api/auth/register", body) }) { login() } // log in right after registering
    }

    private fun login() {
        val body = readLogin()
        background({ Api.call("POST", "/api/auth/login", body) }) { answer ->
            Api.token = answer.getJSONObject("data").getString("token")
            ui.password.text.clear()
            month = YearMonth.now()
            showApp()
            loadAll()
        }
    }

    private fun logout() {
        val token = Api.token // showLogin() clears it
        background({ Api.call("POST", "/api/auth/logout", token = token) }) {}
        showLogin() // do not wait for the answer: the server may be down
    }

    // ---------- Load and show one month ----------
    private fun loadAll() {
        val month = this.month // prints as "2026-12"
        background({
            val expenses = Api.call("GET", "/api/expenses?month=$month").getJSONArray("data")
            val budget = Api.call("GET", "/api/budget?month=$month").getJSONObject("data")
            Pair(expenses, budget)
        }) { (expenses, budget) ->
            val data = "$expenses$budget"
            // Redraw only when something changed, and not if the user picked another month while we were waiting.
            if (data != lastData && month == this.month) {
                lastData = data
                ui.monthText.text = monthName(month)
                showBudget(budget)
                showExpenses(expenses)
            }
        }
    }

    private fun showBudget(b: JSONObject) {
        budget = b.getDouble("budget")
        val remaining = b.getDouble("remaining")
        ui.spent.text = money(b.getDouble("spent"))
        ui.budgetText.text = when {
            budget == 0.0 -> "No budget set"
            remaining >= 0 -> "${money(remaining)} left of ${money(budget)} budget"
            else -> "${money(-remaining)} over ${money(budget)} budget"
        }
        ui.budgetBar.progress = b.getInt("percentUsed") // the bar stops at 100 by itself
        ui.budgetBar.progressTintList =
            ColorStateList.valueOf(getColor(if (remaining < 0 && budget > 0) R.color.red else R.color.gold))
    }

    // Show a list of months, from January last year to December next year (same as the web page).
    private fun pickMonth() {
        val first = YearMonth.of(LocalDate.now().year - 1, 1)
        val months = (0L until 36L).map { first.plusMonths(it) }
        AlertDialog.Builder(this)
            .setSingleChoiceItems(months.map { monthName(it) }.toTypedArray(), months.indexOf(month)) { dialog, i ->
                month = months[i]
                dialog.dismiss()
                loadAll()
            }
            .show()
    }

    private fun askBudget() {
        val input = EditText(this)
        input.inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
        if (budget > 0) input.setText(budget.toBigDecimal().stripTrailingZeros().toPlainString()) // 10000, not 10000.0
        AlertDialog.Builder(this)
            .setTitle("Budget for ${monthName(month)}")
            .setView(input)
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Save") { _, _ ->
                val body = JSONObject().put("month", month.toString()).put("amount", input.text.toString())
                background({ Api.call("PUT", "/api/budget", body) }) { loadAll() }
            }
            .show()
    }

    private fun showExpenses(expenses: JSONArray) {
        ui.emptyText.visibility = if (expenses.length() == 0) View.VISIBLE else View.GONE
        ui.expenseRows.removeAllViews()
        for (i in 0 until expenses.length()) {
            val expense = expenses.getJSONObject(i)
            val items = expense.getJSONArray("items")
            val names = (0 until items.length()).joinToString(", ") { items.getJSONObject(it).getString("name") }
            val day = shortDate(LocalDate.parse(expense.getString("date")))

            val row = ExpenseRowBinding.inflate(layoutInflater, ui.expenseRows, true)
            row.store.text = expense.getString("store")
            row.total.text = money(expense.getDouble("total"))
            row.details.text = "$day, ${expense.getString("category")}: $names"
            row.editBtn.setOnClickListener { editExpense(expense) }
            row.deleteBtn.setOnClickListener { deleteExpense(expense) }
        }
    }

    // ---------- Expense form ----------
    private fun selectCategory(name: String) {
        for (button in categoryButtons) button.isSelected = button.text.toString() == name
    }

    private fun setDate(newDate: LocalDate) {
        date = newDate
        ui.dateBtn.text = shortDate(date)
    }

    // DatePickerDialog counts months from 0, LocalDate from 1.
    private fun pickDate() {
        val dialog = DatePickerDialog(this, { _, year, month, day -> setDate(LocalDate.of(year, month + 1, day)) },
            date.year, date.monthValue - 1, date.dayOfMonth)
        // Only dates that the month list can show (same as the web page).
        val thisYear = LocalDate.now().year
        dialog.datePicker.minDate = toMillis(LocalDate.of(thisYear - 1, 1, 1))
        dialog.datePicker.maxDate = toMillis(LocalDate.of(thisYear + 1, 12, 31))
        dialog.show()
    }

    // The date picker wants its limits as milliseconds.
    private fun toMillis(date: LocalDate) = date.atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()

    // Add one item row (name + price) and return its name field.
    private fun addItemRow(name: String = "", price: String = ""): EditText {
        val row = ItemRowBinding.inflate(layoutInflater, ui.items, true)
        row.name.setText(name)
        row.price.setText(price)
        row.price.addTextChangedListener(object : TextWatcher {
            override fun afterTextChanged(s: Editable?) = showTotal()
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
        })
        row.removeBtn.setOnClickListener {
            ui.items.removeView(row.root)
            if (ui.items.childCount == 0) addItemRow() // always keep one row to type in
            showTotal()
        }
        return row.name
    }

    // Read the item rows. Empty rows are skipped.
    private fun readItems(): JSONArray {
        val items = JSONArray()
        for (i in 0 until ui.items.childCount) {
            val row = ItemRowBinding.bind(ui.items.getChildAt(i))
            val name = row.name.text.toString().trim()
            val price = row.price.text.toString().toDoubleOrNull() ?: 0.0
            if (name != "" || price != 0.0) items.put(JSONObject().put("name", name).put("price", price))
        }
        return items
    }

    // Only a preview: the server calculates the real total.
    private fun showTotal() {
        val items = readItems()
        val total = (0 until items.length()).sumOf { items.getJSONObject(it).getDouble("price") }
        ui.saveBtn.text = "Save · ${money(total)}"
    }

    // Empty the form and go back to "add" mode.
    private fun resetForm() {
        editingId = 0
        ui.formTitle.text = "ADD EXPENSE"
        ui.cancelBtn.visibility = View.GONE
        ui.store.text.clear()
        ui.items.removeAllViews()
        addItemRow()
        selectCategory("Food")
        setDate(LocalDate.now())
        showTotal()
        getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(ui.root.windowToken, 0)
    }

    // ---------- Add / edit / delete ----------
    private fun saveExpense() {
        val body = JSONObject()
            .put("store", ui.store.text.toString())
            .put("category", categoryButtons.first { it.isSelected }.text.toString())
            .put("date", date.toString())
            .put("items", readItems())
        val id = editingId
        val savedMonth = YearMonth.from(date)
        ui.saveBtn.isEnabled = false // a double tap must not save twice
        background({
            if (id == 0) Api.call("POST", "/api/expenses", body) else Api.call("PUT", "/api/expenses/$id", body)
        }, always = { ui.saveBtn.isEnabled = true }) {
            resetForm()
            month = savedMonth // show the month of this expense, so the user sees it in the list
            loadAll()
        }
    }

    // Copy the expense into the form and switch to "edit" mode.
    private fun editExpense(expense: JSONObject) {
        resetForm()
        editingId = expense.getInt("id")
        ui.formTitle.text = "EDIT EXPENSE"
        ui.cancelBtn.visibility = View.VISIBLE
        ui.store.setText(expense.getString("store"))
        selectCategory(expense.getString("category"))
        setDate(LocalDate.parse(expense.getString("date")))
        ui.items.removeAllViews()
        val items = expense.getJSONArray("items")
        for (i in 0 until items.length()) {
            val item = items.getJSONObject(i)
            addItemRow(item.getString("name"), item.getString("price"))
        }
        showTotal()
        ui.store.requestFocus() // also scrolls up to the form
    }

    private fun deleteExpense(expense: JSONObject) {
        val id = expense.getInt("id")
        AlertDialog.Builder(this)
            .setMessage("Delete ${expense.getString("store")}?")
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Delete") { _, _ ->
                background({ Api.call("DELETE", "/api/expenses/$id") }) {
                    if (id == editingId) resetForm() // it was open in the form
                    loadAll()
                }
            }
            .show()
    }
}
