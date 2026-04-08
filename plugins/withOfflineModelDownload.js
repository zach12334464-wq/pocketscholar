const { withMainApplication, withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const OFFLINE_MODEL_DOWNLOAD_MODULE = `
package com.pocketscholar.app

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.Environment
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File

class OfflineModelDownloadModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "OfflineModelDownloadManager"

  @ReactMethod
  fun startDownload(url: String, fileName: String, promise: Promise) {
    try {
      val downloadManager = reactContext.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
      val destinationDirectory =
        reactContext.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: reactContext.filesDir
      val destinationFile = File(destinationDirectory, fileName)
      if (destinationFile.exists()) destinationFile.delete()

      val request = DownloadManager.Request(Uri.parse(url))
        .setTitle("Offline AI model")
        .setDescription("Downloading \$fileName")
        .setAllowedOverMetered(true)
        .setAllowedOverRoaming(true)
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        .setMimeType("application/octet-stream")

      request.setDestinationInExternalFilesDir(
        reactContext,
        Environment.DIRECTORY_DOWNLOADS,
        fileName
      )

      val downloadId = downloadManager.enqueue(request)
      val result = Arguments.createMap().apply {
        putDouble("downloadId", downloadId.toDouble())
        putString("fileUri", Uri.fromFile(destinationFile).toString())
        putString("filePath", destinationFile.absolutePath)
      }
      promise.resolve(result)
    } catch (error: Exception) {
      promise.reject("DOWNLOAD_START_FAILED", error.message, error)
    }
  }

  @ReactMethod
  fun getStatus(downloadId: Double, promise: Promise) {
    try {
      val manager = reactContext.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
      val query = DownloadManager.Query().setFilterById(downloadId.toLong())
      manager.query(query).use { cursor ->
        if (!cursor.moveToFirst()) { promise.resolve(null); return }

        val status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
        val reason = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON))
        val bytesDownloaded = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
        val totalBytes = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
        val localUriIndex = cursor.getColumnIndex(DownloadManager.COLUMN_LOCAL_URI)
        val localUri = if (localUriIndex >= 0) cursor.getString(localUriIndex) else null
        val localFilePath = localUri?.removePrefix("file://")

        val result = Arguments.createMap().apply {
          putDouble("downloadId", downloadId)
          putString("status", statusToString(status))
          putString("reason", reasonToString(status, reason))
          putDouble("bytesDownloaded", bytesDownloaded.toDouble())
          putDouble("totalBytes", totalBytes.toDouble())
          if (localUri != null) putString("localUri", localUri)
          if (localFilePath != null) putString("filePath", localFilePath)
        }
        promise.resolve(result)
      }
    } catch (error: Exception) {
      promise.reject("DOWNLOAD_STATUS_FAILED", error.message, error)
    }
  }

  @ReactMethod
  fun removeDownload(downloadId: Double, promise: Promise) {
    try {
      val manager = reactContext.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
      val query = DownloadManager.Query().setFilterById(downloadId.toLong())
      var localUri: String? = null

      manager.query(query).use { cursor ->
        if (cursor.moveToFirst()) {
          val localUriIndex = cursor.getColumnIndex(DownloadManager.COLUMN_LOCAL_URI)
          if (localUriIndex >= 0) {
            localUri = cursor.getString(localUriIndex)
          }
        }
      }

      manager.remove(downloadId.toLong())

      val filePath = localUri?.removePrefix("file://")
      if (!filePath.isNullOrEmpty()) {
        try {
          File(filePath).delete()
        } catch (_: Exception) {}
      }

      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("DOWNLOAD_REMOVE_FAILED", error.message, error)
    }
  }

  private fun statusToString(status: Int): String = when (status) {
    DownloadManager.STATUS_PENDING -> "pending"
    DownloadManager.STATUS_RUNNING -> "running"
    DownloadManager.STATUS_PAUSED -> "paused"
    DownloadManager.STATUS_SUCCESSFUL -> "successful"
    DownloadManager.STATUS_FAILED -> "failed"
    else -> "unknown"
  }

  private fun reasonToString(status: Int, reason: Int): String {
    if (status == DownloadManager.STATUS_PAUSED) return when (reason) {
      DownloadManager.PAUSED_WAITING_TO_RETRY -> "Waiting to retry"
      DownloadManager.PAUSED_WAITING_FOR_NETWORK -> "Waiting for network"
      DownloadManager.PAUSED_QUEUED_FOR_WIFI -> "Queued for Wi-Fi"
      else -> "Paused"
    }
    if (status == DownloadManager.STATUS_FAILED) return when (reason) {
      DownloadManager.ERROR_CANNOT_RESUME -> "Download could not resume"
      DownloadManager.ERROR_DEVICE_NOT_FOUND -> "Storage device not found"
      DownloadManager.ERROR_FILE_ALREADY_EXISTS -> "Target file already exists"
      DownloadManager.ERROR_FILE_ERROR -> "File write error"
      DownloadManager.ERROR_HTTP_DATA_ERROR -> "HTTP data error"
      DownloadManager.ERROR_INSUFFICIENT_SPACE -> "Not enough storage space"
      DownloadManager.ERROR_TOO_MANY_REDIRECTS -> "Too many redirects"
      DownloadManager.ERROR_UNHANDLED_HTTP_CODE -> "Unhandled HTTP error"
      else -> "Unknown download error"
    }
    return ""
  }
}
`;

const OFFLINE_MODEL_DOWNLOAD_PACKAGE = `
package com.pocketscholar.app

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class OfflineModelDownloadPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(OfflineModelDownloadModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;

const withOfflineModelDownload = (config) => {
  // Step 1: Write Kotlin files during build
  config = withDangerousMod(config, [
    'android',
    async (config) => {
      const packageDir = path.join(
        config.modRequest.platformProjectRoot,
        'app/src/main/java/com/pocketscholar/app'
      );

      fs.mkdirSync(packageDir, { recursive: true });

      fs.writeFileSync(
        path.join(packageDir, 'OfflineModelDownloadModule.kt'),
        OFFLINE_MODEL_DOWNLOAD_MODULE.trim()
      );

      fs.writeFileSync(
        path.join(packageDir, 'OfflineModelDownloadPackage.kt'),
        OFFLINE_MODEL_DOWNLOAD_PACKAGE.trim()
      );

      return config;
    },
  ]);

  // Step 2: Register the package in MainApplication.kt
  config = withMainApplication(config, (config) => {
    let contents = config.modResults.contents;

    if (!contents.includes('OfflineModelDownloadPackage')) {
      contents = contents.replace(
        'PackageList(this).packages.apply {',
        'PackageList(this).packages.apply {\n              add(OfflineModelDownloadPackage())'
      );
      config.modResults.contents = contents;
    }

    return config;
  });

  return config;
};

module.exports = withOfflineModelDownload;
