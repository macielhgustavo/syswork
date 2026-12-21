package br.com.syswork.live

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.WindowManager
import android.webkit.*
import android.widget.*
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager

// Live only. The OS WebView and the React Native HTTP stack share the
// app-private Android cookie jar. No token or password crosses this module.
class LiveAccessPackage : ReactPackage {
  override fun createNativeModules(ctx: ReactApplicationContext): List<NativeModule> =
    listOf(LiveAccess(ctx))
  override fun createViewManagers(ctx: ReactApplicationContext): List<ViewManager<in Nothing, in Nothing>> =
    emptyList()
}

class LiveAccess(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "LiveAccess"
  @ReactMethod fun open() {
    ctx.startActivity(Intent(ctx, LiveLogin::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }
  @ReactMethod fun forget() {
    android.os.Handler(android.os.Looper.getMainLooper()).post {
      CookieManager.getInstance().removeAllCookies(null)
      WebStorage.getInstance().deleteAllData()
    }
  }
}

class LiveLogin : Activity() {
  private val server = "syswork-git-integration-live-gustavos-projects-99423559.vercel.app"
  private lateinit var view: WebView
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    val box = LinearLayout(this)
    box.orientation = LinearLayout.VERTICAL
    box.fitsSystemWindows = true
    box.setBackgroundColor(Color.WHITE)
    val info = TextView(this)
    info.setTextColor(Color.BLACK)
    info.setPadding(32,32,32,20)
    info.text = "Acesso privado · Use o e-mail da Vercel"
    box.addView(info)
    view = WebView(this)
    box.addView(view, LinearLayout.LayoutParams(-1,0,1f))
    val back = Button(this)
    back.text = "Voltar ao Syswork"
    back.setOnClickListener { finish() }
    box.addView(back)
    setContentView(box)
    view.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      allowContentAccess = false
      allowFileAccess = false
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
      cacheMode = WebSettings.LOAD_NO_CACHE
    }
    CookieManager.getInstance().setAcceptThirdPartyCookies(view,false)
    view.webViewClient = object : WebViewClient() {
      private fun safe(uri: Uri) = uri.scheme == "https" && uri.host in setOf(server,"vercel.com") &&
        uri.userInfo == null && uri.port in setOf(-1,443)
      override fun shouldOverrideUrlLoading(v: WebView, req: WebResourceRequest): Boolean {
        if (!req.isForMainFrame || safe(req.url)) return false
        Toast.makeText(this@LiveLogin,"Use a opção de acesso por e-mail da Vercel.",Toast.LENGTH_LONG).show()
        return true
      }
      override fun onPageStarted(v: WebView, url: String, icon: android.graphics.Bitmap?) {
        val uri = Uri.parse(url)
        if (!safe(uri)) { v.stopLoading(); return }
        info.text = if (uri.host == server) "Live · Ao ver status ok, volte ao Syswork." else "vercel.com · Continue por e-mail"
      }
    }
    view.loadUrl("https://$server/api/v1/health")
  }
  override fun onDestroy() {
    view.stopLoading()
    view.destroy()
    super.onDestroy()
  }
}
