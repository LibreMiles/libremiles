package org.libremiles.partnersession

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.facebook.react.bridge.ReactContext
import com.facebook.react.uimanager.PixelUtil
import com.facebook.react.uimanager.UIManagerHelper
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.WeakHashMap
import java.util.UUID

class PartnerSessionModule : Module() {
  private val owners = PartnerProfileScope.uuid
  private val providers = setOf("air-india", "indigo", "accor", "marriott", "singapore-airlines",
    "qatar-airways", "virgin-atlantic", "emirates", "british-airways")
  private val bindings = WeakHashMap<WebView, String>()
  private val pristineKey = "pristine-install-v1"
  private val profileRegistryLock = Any()

  private fun supportsProfiles(): Boolean = try {
    runCatching { appContext.reactContext?.let(::rememberPristineInstall) }
    WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE) &&
      WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
  } catch (_: RuntimeException) {
    false
  }

  private fun slotName(owner: String, provider: String): String? =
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

  private fun markers(context: Context) =
    context.getSharedPreferences("libremiles-partner-profiles", Context.MODE_PRIVATE)

  @Suppress("DEPRECATION")
  private fun installedAt(context: Context): Long =
    context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime

  // Capture affirmative evidence before asking AndroidX about features: the
  // query itself can initialize the default WebView data directory.
  private fun rememberPristineInstall(context: Context): Unit = synchronized(profileRegistryLock) {
    val registry = markers(context)
    if (PartnerProfileScope.canEstablishPristineInventory(
        registry.all.keys, context.dataDir.list(),
        context.createDeviceProtectedStorageContext().dataDir.list(),
      )) {
      registry.edit().putLong(pristineKey, installedAt(context)).commit()
    }
  }

  private fun isProfileForSlot(name: String, slot: String) =
    PartnerProfileScope.matches(name, slot)

  private fun purgeRetired(markers: SharedPreferences, slot: String? = null): Boolean {
    val pending = markers.all.keys.filter { key ->
      key.startsWith("retired:") && (slot == null || isProfileForSlot(key.removePrefix("retired:"), slot))
    }
    if (pending.isEmpty()) return true
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) return false
    val store = ProfileStore.getInstance()
    var allDeleted = true
    for (key in pending) {
      // Only a slot the user explicitly unlinked/deleted can have this marker.
      val profile = key.removePrefix("retired:")
      val deleted = try {
        profile !in store.allProfileNames || store.deleteProfile(profile)
      } catch (_: RuntimeException) {
        // Chromium may retain a previously bound profile in memory until next launch.
        false
      }
      if (!deleted || !markers.edit().remove(key).commit()) allDeleted = false
    }
    return allDeleted
  }

  private fun bind(tag: Int, owner: String, provider: String, smokePages: String?): String {
    val slot = slotName(owner, provider) ?: return "unavailable"
    val context = appContext.reactContext as? ReactContext ?: return "unavailable"
    if (!supportsProfiles()) return "unavailable"
    val smoke = context.packageName == "org.libremiles.smoke"
    if (smoke != (smokePages != null)) return "unavailable"
    val host = try {
      UIManagerHelper.getUIManagerForReactTag(context, tag)?.resolveView(tag)
    } catch (_: RuntimeException) {
      null
    } ?: return "pending"
    val browser = findBrowser(host) ?: return "pending"
    // Bind while the RN view has neither source nor scripts. Never use the default jar.
    return try {
      val markers = markers(context)
      val activeKey = "active:$slot"
      val savedProfile = markers.getString(activeKey, null)
      if (savedProfile != null && !isProfileForSlot(savedProfile, slot)) return "unavailable"
      val name = savedProfile ?: "$slot-${UUID.randomUUID()}"
      bindings[browser]?.let { return if (it == name) "ready" else "unavailable" }
      val bindingRecorded = synchronized(profileRegistryLock) {
        // Invalidate the pristine proof in the same durable transaction that
        // records this binding, before native WebView can create any profile.
        markers.edit().remove(pristineKey).putString(activeKey, name).commit()
      }
      if (!bindingRecorded) return "unavailable"
      WebViewCompat.setProfile(browser, name)
      // The dedicated smoke package never sends partner traffic even if fixture code is wrong.
      val pages = if (smoke && smokePages != null) {
        browser.settings.blockNetworkLoads = true
        PartnerWebViewClient.parseFixturePages(smokePages) ?: return "unavailable"
      } else null
      val client = PartnerWebViewClient(provider, pages) {
        sendEvent("partnerNavigationBlocked", mapOf("tag" to tag))
      }
      browser.webViewClient = client
      // The standard RN Android bridge gives only origin, not the full document
      // URL, and accepts iframe messages. Preserve the pilot's exact-page check
      // using native sender metadata, never a URL supplied in the payload.
      WebViewCompat.addWebMessageListener(browser, "ReactNativeWebView", observationOrigins(provider)) {
        view, message, sourceOrigin, isMainFrame, _ ->
        if (!isMainFrame || bindings[view] != name || markers.getString(activeKey, null) != name) {
          return@addWebMessageListener
        }
        val payload = try { message.data } catch (_: IllegalStateException) { null }
        val url = view.url ?: return@addWebMessageListener
        if (payload == null || payload.length > 65_536 || url.length > 4_096 || !client.permitsDocument(url)) return@addWebMessageListener
        val current = Uri.parse(url)
        if (current.scheme != "https" || current.scheme != sourceOrigin.scheme ||
          current.host != sourceOrigin.host || effectivePort(current) != effectivePort(sourceOrigin) ||
          current.userInfo != null) return@addWebMessageListener
        sendEvent("partnerMessage", mapOf("tag" to tag, "url" to url, "data" to payload))
      }
      if (provider == "air-india") {
        appContext.currentActivity?.let { activity ->
          observePartnerKeyboardOverlap(host, activity) { overlap ->
            sendEvent("partnerKeyboardOverlap", mapOf("tag" to tag, "bottomInset" to PixelUtil.toDIPFromPixel(overlap.toFloat())))
          }
        }
      }
      bindings[browser] = name
      "ready"
    } catch (_: RuntimeException) {
      "unavailable"
    }
  }

  private fun clearProfile(owner: String, provider: String): String {
    val slot = slotName(owner, provider) ?: return "failed"
    val context = appContext.reactContext ?: return "failed"
    return try {
      runCatching { rememberPristineInstall(context) }
      val markers = markers(context)
      val activeKey = "active:$slot"
      val name = markers.getString(activeKey, null)
      if (name != null && !isProfileForSlot(name, slot)) return "failed"
      val multiProfile = try {
        WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)
      } catch (_: RuntimeException) {
        null
      }
      if (multiProfile == false && PartnerProfileScope.canConfirmEmptyWithoutInventory(
          multiProfile, markers.all, pristineKey, installedAt(context),
        )) return "cleared"

      val discovered = try {
        if (multiProfile == true) {
          ProfileStore.getInstance().let { it to it.allProfileNames }
        } else null
      } catch (_: RuntimeException) {
        null
      }
      // Profile names encode the exact owner/provider slot independently of the
      // registry. Include orphaned generations without touching any other slot.
      val profiles = PartnerProfileScope.retirementCandidates(slot, name, discovered?.second.orEmpty())
      val editor = markers.edit().remove(activeKey)
      for (profile in profiles) editor.putBoolean("retired:$profile", true)
      if (!editor.commit()) return "failed"
      // Even when we could revoke the known binding, absence of an inventory
      // cannot prove there are no additional retired or orphaned profiles.
      val store = discovered?.first ?: return "failed"
      // Revocation is durable even if Chromium cannot remove a file until restart.
      if (purgeRetired(markers, slot) && store.allProfileNames.none { isProfileForSlot(it, slot) }) {
        "cleared"
      } else {
        "retired"
      }
    } catch (_: RuntimeException) {
      "failed"
    }
  }

  override fun definition() = ModuleDefinition {
    Name("PartnerSession")
    Events("partnerMessage", "partnerKeyboardOverlap", "partnerNavigationBlocked")
    OnCreate {
      Handler(Looper.getMainLooper()).post {
        val context = appContext.reactContext ?: return@post
        runCatching { purgeRetired(markers(context)) }
      }
    }
    Function("supportsAndroidProfiles") { supportsProfiles() }
    Function("isAndroidSmokeBuild") { appContext.reactContext?.packageName == "org.libremiles.smoke" }
    AsyncFunction("bindAndroidProfile") { tag: Int, owner: String, provider: String, smokePages: String? ->
      bind(tag, owner, provider, smokePages)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("clearAndroidProfile") { owner: String, provider: String ->
      clearProfile(owner, provider)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("clearAndroidOwner") { owner: String ->
      owners.matches(owner) && providers.map { clearProfile(owner, it) }.all { it == "cleared" }
    }.runOnQueue(Queues.MAIN)
  }
}
