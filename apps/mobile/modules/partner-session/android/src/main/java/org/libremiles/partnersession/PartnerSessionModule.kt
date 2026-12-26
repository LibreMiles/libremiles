package org.libremiles.partnersession

import android.content.Context
import android.net.Uri
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.facebook.react.bridge.ReactContext
import com.facebook.react.uimanager.UIManagerHelper
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.WeakHashMap

class PartnerSessionModule : Module() {
  private val owners = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
  private val providers = setOf("air-india", "indigo", "accor", "marriott", "singapore-airlines",
    "qatar-airways", "virgin-atlantic", "emirates", "british-airways")
  private val bindings = WeakHashMap<WebView, String>()

  private fun supportsProfiles(): Boolean = try {
    WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE) &&
      WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
  } catch (_: RuntimeException) {
    false
  }

  private fun profileName(owner: String, provider: String): String? =
    if (owners.matches(owner) && provider in providers) "libremiles-$owner-$provider" else null

  private fun findBrowser(view: View?): WebView? {
    if (view is WebView) return view
    if (view !is ViewGroup) return null
    for (index in 0 until view.childCount) {
      findBrowser(view.getChildAt(index))?.let { return it }
    }
    return null
  }

  private fun effectivePort(uri: Uri): Int = if (uri.port < 0) 443 else uri.port

  private fun observationOrigins(provider: String): Set<String> = when (provider) {
    "air-india" -> setOf("https://www.airindia.com")
    "indigo" -> setOf("https://www.goindigo.in")
    "accor" -> setOf("https://all.accor.com")
    "marriott" -> setOf("https://www.marriott.com")
    "singapore-airlines" -> setOf("https://www.singaporeair.com")
    "qatar-airways" -> setOf("https://www.qatarairways.com")
    "virgin-atlantic" -> setOf("https://www.virginatlantic.com", "https://flywith.virginatlantic.com")
    "emirates" -> setOf("https://www.emirates.com")
    "british-airways" -> setOf("https://www.britishairways.com")
    else -> emptySet()
  }

  private fun bind(tag: Int, owner: String, provider: String): String {
    val name = profileName(owner, provider) ?: return "unavailable"
    val context = appContext.reactContext as? ReactContext ?: return "unavailable"
    if (!supportsProfiles()) return "unavailable"
    val browser = try {
      findBrowser(UIManagerHelper.getUIManagerForReactTag(context, tag)?.resolveView(tag))
    } catch (_: RuntimeException) {
      null
    } ?: return "pending"
    bindings[browser]?.let { return if (it == name) "ready" else "unavailable" }
    // Bind while the RN view has neither source nor scripts. Never use the default jar.
    return try {
      val markers = context.getSharedPreferences("libremiles-partner-profiles", Context.MODE_PRIVATE)
      if (!markers.edit().putBoolean(name, true).commit()) return "unavailable"
      WebViewCompat.setProfile(browser, name)
      // The dedicated smoke package never sends partner traffic even if fixture code is wrong.
      if (context.packageName == "org.libremiles.smoke") browser.settings.blockNetworkLoads = true
      // The standard RN Android bridge gives only origin, not the full document
      // URL, and accepts iframe messages. Preserve the pilot's exact-page check
      // using native sender metadata, never a URL supplied in the payload.
      WebViewCompat.addWebMessageListener(browser, "ReactNativeWebView", observationOrigins(provider)) {
        view, message, sourceOrigin, isMainFrame, _ ->
        if (!isMainFrame || bindings[view] != name) return@addWebMessageListener
        val payload = try { message.data } catch (_: IllegalStateException) { null }
        val url = view.url ?: return@addWebMessageListener
        if (payload == null || payload.length > 65_536 || url.length > 4_096) return@addWebMessageListener
        val current = Uri.parse(url)
        val observedUrl = if (context.packageName == "org.libremiles.smoke" && provider == "emirates" &&
          sourceOrigin.scheme == "https" &&
          sourceOrigin.host == "www.emirates.com" && sourceOrigin.port in setOf(-1, 443)) {
          // loadDataWithBaseURL gives inline synthetic HTML a trusted base origin,
          // but the native URL getter can report an opaque history URL. The smoke build cannot use the network.
          "https://www.emirates.com/in/english/skywards/account/my-profile/personal-details/"
        } else {
          if (current.scheme != "https" || current.scheme != sourceOrigin.scheme ||
            current.host != sourceOrigin.host || effectivePort(current) != effectivePort(sourceOrigin) ||
            current.userInfo != null) return@addWebMessageListener
          url
        }
        sendEvent("partnerMessage", mapOf("tag" to tag, "url" to observedUrl, "data" to payload))
      }
      bindings[browser] = name
      "ready"
    } catch (_: RuntimeException) {
      "unavailable"
    }
  }

  private fun clearProfile(owner: String, provider: String): Boolean {
    val name = profileName(owner, provider) ?: return false
    val context = appContext.reactContext ?: return false
    val markers = context.getSharedPreferences("libremiles-partner-profiles", Context.MODE_PRIVATE)
    return try {
      if (!supportsProfiles()) return !markers.contains(name)
      val store = ProfileStore.getInstance()
      if (name in store.allProfileNames && !store.deleteProfile(name)) return false
      markers.edit().remove(name).commit()
    } catch (_: RuntimeException) {
      // The WebView may still be mounted. Do not claim cleanup or clear any other profile.
      false
    }
  }

  override fun definition() = ModuleDefinition {
    Name("PartnerSession")
    Events("partnerMessage")
    Function("supportsAndroidProfiles") { supportsProfiles() }
    Function("isAndroidSmokeBuild") { appContext.reactContext?.packageName == "org.libremiles.smoke" }
    AsyncFunction("bindAndroidProfile") { tag: Int, owner: String, provider: String ->
      bind(tag, owner, provider)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("clearAndroidProfile") { owner: String, provider: String ->
      clearProfile(owner, provider)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("clearAndroidOwner") { owner: String ->
      owners.matches(owner) && providers.map { clearProfile(owner, it) }.all { it }
    }.runOnQueue(Queues.MAIN)
  }
}
