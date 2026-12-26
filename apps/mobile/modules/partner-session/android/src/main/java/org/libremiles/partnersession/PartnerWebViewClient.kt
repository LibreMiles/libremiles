package org.libremiles.partnersession

import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import com.facebook.react.bridge.WritableMap
import com.reactnativecommunity.webview.RNCWebViewClient
import org.json.JSONObject

/** Reuses the pinned RNC policy callback, adding Android's trusted request frame flag. */
internal class PartnerWebViewClient(
  private val fixturePages: Map<String, String>?,
) : RNCWebViewClient() {
  private var requestFrame: Boolean? = null

  override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
    // RNC 14 drops isForMainFrame before dispatch. Only the synchronous event
    // for this native request receives the flag; messages don't carry it.
    val previous = requestFrame
    requestFrame = request.isForMainFrame
    return try {
      super.shouldOverrideUrlLoading(view, request.url.toString())
    } finally {
      requestFrame = previous
    }
  }

  override fun createWebViewEvent(view: WebView, url: String): WritableMap =
    super.createWebViewEvent(view, url).also { event ->
      requestFrame?.let { event.putBoolean("isTopFrame", it) }
    }

  override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
    val pages = fixturePages ?: return super.shouldInterceptRequest(view, request)
    // The smoke client never delegates to the network; unmatched URLs and
    // subresources fail locally even if the normal browser policy allows them.
    val key = routeKey(request.url)
    val fixtureFrame = request.url.encodedPath == FIXTURE_FRAME_PATH
    val html = if (request.method == "GET" && request.isForMainFrame != fixtureFrame) pages[key] else null
    val body = html ?: "<!doctype html><title>Unavailable synthetic route</title><h1>Unavailable synthetic route</h1>"
    val frameOrigins = pages.keys.filter { it.endsWith(FIXTURE_FRAME_PATH) }
      .map { it.removeSuffix(FIXTURE_FRAME_PATH) }
    val framePolicy = if (frameOrigins.isEmpty()) "'none'" else frameOrigins.joinToString(" ")
    return WebResourceResponse(
      "text/html", "UTF-8", if (html == null) 404 else 200, if (html == null) "Not Found" else "OK",
      mapOf(
        "Cache-Control" to "no-store",
        "X-Content-Type-Options" to "nosniff",
        "Content-Security-Policy" to
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; frame-src $framePolicy; base-uri 'none'",
      ),
      body.byteInputStream(Charsets.UTF_8),
    )
  }

  companion object {
    private const val FIXTURE_FRAME_PATH = "/__libremiles-synthetic-frame"

    private fun routeKey(uri: Uri): String? {
      val host = uri.host ?: return null
      if (!host.matches(Regex("[a-z0-9.\\-]+")) ||
        uri.scheme != "https" || uri.userInfo != null || (uri.port != -1 && uri.port != 443)) return null
      val path = uri.encodedPath?.ifEmpty { "/" } ?: "/"
      // Query and fragment may change the synthetic page's state, not its route.
      return "https://$host$path"
    }

    fun parseFixturePages(raw: String): Map<String, String>? {
      if (raw.length > 200_000) return null
      val objectValue = JSONObject(raw)
      if (objectValue.length() !in 1..24) return null
      val pages = mutableMapOf<String, String>()
      for (url in objectValue.keys()) {
        val uri = Uri.parse(url)
        val key = routeKey(uri) ?: return null
        if (uri.query != null || uri.fragment != null || key in pages) return null
        val html = objectValue.getString(url)
        if (html.length !in 1..32_768) return null
        pages[key] = html
      }
      return pages
    }
  }
}
