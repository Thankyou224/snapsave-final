package com.snapsave

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

// An error answer from the server, for example 400 "store is required".
class ApiError(val status: Int, message: String) : Exception(message)

// Sends HTTP requests to our server. Must run on a background thread (see background() in MainActivity).
object Api {
    // Inside the emulator, 10.0.2.2 is the PC that runs the emulator (127.0.0.1 would be the phone itself).
    private const val SERVER = "http://10.0.2.2:3000"

    var token = "" // from /api/auth/login, sent with every request. Empty = not logged in.

    // Send one request and return the whole JSON answer: { success, data }.
    fun call(method: String, path: String, body: JSONObject? = null, token: String = Api.token): JSONObject {
        val connection = URL(SERVER + path).openConnection() as HttpURLConnection
        connection.requestMethod = method
        connection.connectTimeout = 3000
        connection.readTimeout = 3000
        connection.setRequestProperty("Authorization", "Bearer $token")
        if (body != null) {
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
            connection.outputStream.use { it.write(body.toString().toByteArray()) }
        }

        val status = connection.responseCode
        val stream = if (status < 400) connection.inputStream else connection.errorStream
        val json = JSONObject(stream.bufferedReader().use { it.readText() })
        if (!json.getBoolean("success")) throw ApiError(status, json.getString("error"))
        return json
    }
}
