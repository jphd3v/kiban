package io.github.jphd3v.shoutan.shortcuts

import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class Shortcut : Record {
  @Field val id: String = ""
  @Field val label: String = ""
  /** A bundled image as React Native names it in a release build: a drawable resource's name. */
  @Field val icon: String = ""
  /** The deep link the shortcut opens, such as shoutan://go. */
  @Field val link: String = ""
}

/** Launcher shortcuts: the ones a long press on the app's icon lists, and icons pinned to the home screen. */
class ShortcutsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("No React context")

  override fun definition() = ModuleDefinition {
    Name("Shortcuts")

    Function("setShortcuts") { shortcuts: List<Shortcut> ->
      ShortcutManagerCompat.setDynamicShortcuts(context, shortcuts.map { info(it) })
    }

    Function("canPin") { ShortcutManagerCompat.isRequestPinShortcutSupported(context) }

    // The launcher asks the player to confirm; false when it can't ask.
    Function("pin") { shortcut: Shortcut -> ShortcutManagerCompat.requestPinShortcut(context, info(shortcut), null) }
  }

  private fun info(s: Shortcut): ShortcutInfoCompat {
    val ctx = context
    val launcher = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.component
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(s.link)).setComponent(launcher)
    return ShortcutInfoCompat.Builder(ctx, s.id)
      .setShortLabel(s.label)
      .setIcon(icon(ctx, s.icon))
      .setIntent(intent)
      .build()
  }

  // In a development build the image comes from Metro, not the APK: the app's own icon stands in.
  private fun icon(ctx: Context, name: String): IconCompat {
    val id = ctx.resources.getIdentifier(name, "drawable", ctx.packageName)
    val bitmap = if (id != 0) BitmapFactory.decodeResource(ctx.resources, id) else null
    return if (bitmap != null) IconCompat.createWithAdaptiveBitmap(bitmap) else IconCompat.createWithResource(ctx, ctx.applicationInfo.icon)
  }
}
