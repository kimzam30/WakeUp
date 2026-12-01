package expo.modules.wakeupocr

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class WakeupOcrModule : Module() {
  private val ctx get() = requireNotNull(appContext.reactContext) { "no context" }

  override fun definition() = ModuleDefinition {
    Name("WakeupOcr")
    // every word with its box, read on the phone; the picture never leaves it
    AsyncFunction("recognize") { uri: String, promise: Promise ->
      val image = try { InputImage.fromFilePath(ctx, Uri.parse(uri)) } catch (e: Exception) { promise.reject("ERR_IMAGE", "Couldn't open that picture", e); return@AsyncFunction }
      val client = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      client.process(image)
        .addOnSuccessListener { text ->
          val words = mutableListOf<Map<String, Any>>()
          for (block in text.textBlocks) for (line in block.lines) for (el in line.elements) {
            val b = el.boundingBox ?: continue
            words.add(mapOf("text" to el.text, "x" to b.left, "y" to b.top, "w" to b.width(), "h" to b.height()))
          }
          client.close()
          promise.resolve(words)
        }
        .addOnFailureListener { e -> client.close(); promise.reject("ERR_OCR", e.message ?: "Text recognition failed", e) }
    }
  }
}
