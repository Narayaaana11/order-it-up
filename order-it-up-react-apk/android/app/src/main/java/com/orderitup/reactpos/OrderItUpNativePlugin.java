package com.orderitup.reactpos;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.database.sqlite.SQLiteStatement;
import android.os.Build;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(
    name = "OrderItUpNative",
    permissions = {
        @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }),
        @Permission(alias = "bluetooth", strings = {
            Manifest.permission.BLUETOOTH_CONNECT,
            Manifest.permission.BLUETOOTH_SCAN
        })
    }
)
public class OrderItUpNativePlugin extends Plugin {

    private static final String DB_NAME = "order_it_up_android.db";
    private static final int DB_VERSION = 1;
    private static final String KEYSTORE_ALIAS = "order_it_up_secure_prefs_key";
    private static final String SECURE_PREFS_NAME = "oiu_secure_prefs";
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final int BT_CONNECT_TIMEOUT_MS = 5000;

    private PosSqliteHelper dbHelper;
    private final ExecutorService sqliteExecutor = Executors.newSingleThreadExecutor();
    private final ScheduledExecutorService watchdogExecutor = Executors.newSingleThreadScheduledExecutor();

    @Override
    protected void handleOnDestroy() {
        sqliteExecutor.shutdown();
        watchdogExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    private synchronized PosSqliteHelper getDbHelper() {
        if (dbHelper == null) {
            dbHelper = new PosSqliteHelper(getContext().getApplicationContext());
        }
        return dbHelper;
    }

    @PluginMethod
    public void getDeviceInfo(PluginCall call) {
        JSObject ret = new JSObject();
        String androidId = Settings.Secure.getString(
            getContext().getContentResolver(),
            Settings.Secure.ANDROID_ID
        );
        ret.put("deviceId", androidId != null ? androidId : "android-unknown");
        ret.put("model", Build.MODEL != null ? Build.MODEL : "Android");
        ret.put("manufacturer", Build.MANUFACTURER != null ? Build.MANUFACTURER : "Unknown");
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        try {
            String versionName = getContext()
                .getPackageManager()
                .getPackageInfo(getContext().getPackageName(), 0)
                .versionName;
            ret.put("appVersion", versionName != null ? versionName : "1.0.0");
        } catch (Exception e) {
            ret.put("appVersion", "1.0.0");
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void getHardwareCapabilities(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        boolean hasCamera = pm.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY);
        boolean hasBluetooth = pm.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH);
        boolean hasUsbHost = pm.hasSystemFeature(PackageManager.FEATURE_USB_HOST);

        boolean btConnectGranted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            btConnectGranted = ContextCompat.checkSelfPermission(
                getContext(),
                Manifest.permission.BLUETOOTH_CONNECT
            ) == PackageManager.PERMISSION_GRANTED;
        }

        JSObject ret = new JSObject();
        ret.put("camera", hasCamera);
        ret.put("bluetooth", hasBluetooth);
        ret.put("bluetoothPermissionGranted", btConnectGranted);
        ret.put("usbHost", hasUsbHost);
        ret.put("networkPrinter", true);
        ret.put("sqlite", true);
        ret.put("secureStorage", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestHardwarePermissions(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            requestPermissionForAliases(new String[] { "bluetooth", "camera" }, call, "permissionsCallback");
        } else {
            requestPermissionForAlias("camera", call, "permissionsCallback");
        }
    }

    @PermissionCallback
    private void permissionsCallback(PluginCall call) {
        getHardwareCapabilities(call);
    }

    // ── Persistent SQLite Bridge ─────────────────────────────────────────────

    @PluginMethod
    public void sqliteExec(PluginCall call) {
        String sql = call.getString("sql");
        if (sql == null || sql.trim().isEmpty()) {
            call.reject("Missing SQL statement");
            return;
        }
        JSArray params = call.getArray("params", new JSArray());
        sqliteExecutor.execute(() -> {
            try {
                SQLiteDatabase db = getDbHelper().getWritableDatabase();
                Object[] bindArgs = toObjectArray(params);
                if (bindArgs.length > 0) {
                    db.execSQL(sql, bindArgs);
                } else {
                    db.execSQL(sql);
                }
                JSObject ret = new JSObject();
                ret.put("success", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("SQLite exec failed: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void sqliteQuery(PluginCall call) {
        String sql = call.getString("sql");
        if (sql == null || sql.trim().isEmpty()) {
            call.reject("Missing SQL query");
            return;
        }
        JSArray params = call.getArray("params", new JSArray());
        sqliteExecutor.execute(() -> {
            try {
                SQLiteDatabase db = getDbHelper().getReadableDatabase();
                String[] selectionArgs = toStringArray(params);
                Cursor cursor = db.rawQuery(sql, selectionArgs);
                JSArray rows = new JSArray();
                try {
                    String[] columnNames = cursor.getColumnNames();
                    while (cursor.moveToNext()) {
                        JSObject row = new JSObject();
                        for (int i = 0; i < columnNames.length; i++) {
                            int type = cursor.getType(i);
                            switch (type) {
                                case Cursor.FIELD_TYPE_NULL:
                                    row.put(columnNames[i], JSONObject.NULL);
                                    break;
                                case Cursor.FIELD_TYPE_INTEGER:
                                    row.put(columnNames[i], cursor.getLong(i));
                                    break;
                                case Cursor.FIELD_TYPE_FLOAT:
                                    row.put(columnNames[i], cursor.getDouble(i));
                                    break;
                                case Cursor.FIELD_TYPE_BLOB:
                                    row.put(columnNames[i], Base64.encodeToString(cursor.getBlob(i), Base64.NO_WRAP));
                                    break;
                                case Cursor.FIELD_TYPE_STRING:
                                default:
                                    row.put(columnNames[i], cursor.getString(i));
                                    break;
                            }
                        }
                        rows.put(row);
                    }
                } finally {
                    cursor.close();
                }
                JSObject ret = new JSObject();
                ret.put("rows", rows);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("SQLite query failed: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void sqliteTransaction(PluginCall call) {
        JSArray statements = call.getArray("statements");
        if (statements == null) {
            call.reject("Missing statements array");
            return;
        }
        sqliteExecutor.execute(() -> {
            SQLiteDatabase db = getDbHelper().getWritableDatabase();
            db.beginTransaction();
            try {
                for (int i = 0; i < statements.length(); i++) {
                    JSONObject stmtObj = statements.getJSONObject(i);
                    String sql = stmtObj.getString("sql");
                    JSONArray params = stmtObj.optJSONArray("params");
                    Object[] bindArgs = params != null ? toObjectArray(params) : new Object[0];
                    if (bindArgs.length > 0) {
                        db.execSQL(sql, bindArgs);
                    } else {
                        db.execSQL(sql);
                    }
                }
                db.setTransactionSuccessful();
                JSObject ret = new JSObject();
                ret.put("success", true);
                ret.put("count", statements.length());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("SQLite transaction failed: " + e.getMessage(), e);
            } finally {
                db.endTransaction();
            }
        });
    }

    // ── Keystore-Backed Secure Storage ───────────────────────────────────────

    @PluginMethod
    public void secureSet(PluginCall call) {
        String key = call.getString("key");
        String value = call.getString("value");
        if (key == null || value == null) {
            call.reject("Missing key or value");
            return;
        }
        try {
            String encrypted = encryptWithKeystore(value);
            SharedPreferences prefs = getContext().getSharedPreferences(SECURE_PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putString(key, encrypted).apply();
            JSObject ret = new JSObject();
            ret.put("success", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Secure storage write failed: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void secureGet(PluginCall call) {
        String key = call.getString("key");
        if (key == null) {
            call.reject("Missing key");
            return;
        }
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(SECURE_PREFS_NAME, Context.MODE_PRIVATE);
            String encrypted = prefs.getString(key, null);
            JSObject ret = new JSObject();
            ret.put("value", encrypted != null ? decryptWithKeystore(encrypted) : JSONObject.NULL);
            call.resolve(ret);
        } catch (KeyPermanentlyInvalidatedException | AEADBadTagException | IllegalArgumentException e) {
            // Clear unreadable entry so user can re-authenticate cleanly instead of locking out.
            SharedPreferences prefs = getContext().getSharedPreferences(SECURE_PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().remove(key).apply();
            JSObject ret = new JSObject();
            ret.put("value", JSONObject.NULL);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Secure storage read failed: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void secureRemove(PluginCall call) {
        String key = call.getString("key");
        if (key == null) {
            call.reject("Missing key");
            return;
        }
        SharedPreferences prefs = getContext().getSharedPreferences(SECURE_PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().remove(key).apply();
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    // ── ESC/POS Printing (Network TCP & Bluetooth SPP) ───────────────────────

    @PluginMethod
    public void printEscPosTcp(PluginCall call) {
        String host = call.getString("host");
        int rawPort = call.getInt("port", 9100);
        if (rawPort < 1 || rawPort > 65535) {
            call.reject("Invalid printer port (expected 1-65535)");
            return;
        }
        final int port = rawPort;
        String base64Data = call.getString("data");
        int timeoutMs = Math.max(500, Math.min(15000, call.getInt("timeoutMs", 4000)));

        if (host == null || host.trim().isEmpty() || base64Data == null) {
            call.reject("Missing printer host or payload data");
            return;
        }

        getBridge().execute(() -> {
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                try (Socket socket = new Socket()) {
                    socket.connect(new InetSocketAddress(host.trim(), port), timeoutMs);
                    socket.setSoTimeout(timeoutMs);
                    OutputStream out = socket.getOutputStream();
                    out.write(bytes);
                    out.flush();
                }
                JSObject ret = new JSObject();
                ret.put("success", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Network print failed (" + host + ":" + port + "): " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void listBluetoothPrinters(PluginCall call) {
        BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
        if (adapter == null) {
            call.reject("Bluetooth hardware is not available on this device");
            return;
        }
        if (!adapter.isEnabled()) {
            call.reject("Bluetooth is turned off");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
            call.reject("BLUETOOTH_CONNECT permission not granted");
            return;
        }
        try {
            Set<BluetoothDevice> bonded = adapter.getBondedDevices();
            JSArray devices = new JSArray();
            if (bonded != null) {
                for (BluetoothDevice device : bonded) {
                    JSObject item = new JSObject();
                    item.put("name", device.getName() != null ? device.getName() : "Unknown Device");
                    item.put("address", device.getAddress());
                    devices.put(item);
                }
            }
            JSObject ret = new JSObject();
            ret.put("devices", devices);
            call.resolve(ret);
        } catch (SecurityException e) {
            call.reject("Bluetooth permission denied: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void printEscPosBluetooth(PluginCall call) {
        String address = call.getString("address");
        String base64Data = call.getString("data");
        if (address == null || address.trim().isEmpty() || base64Data == null) {
            call.reject("Missing Bluetooth printer address or payload data");
            return;
        }
        BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
        if (adapter == null) {
            call.reject("Bluetooth hardware is not available on this device");
            return;
        }
        if (!adapter.isEnabled()) {
            call.reject("Bluetooth is turned off");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
            call.reject("BLUETOOTH_CONNECT permission not granted");
            return;
        }

        getBridge().execute(() -> {
            BluetoothSocket socket = null;
            ScheduledFuture<?> timeoutTask = null;
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                BluetoothDevice device = adapter.getRemoteDevice(address.trim());
                socket = device.createRfcommSocketToServiceRecord(SPP_UUID);
                final BluetoothSocket activeSocket = socket;
                timeoutTask = watchdogExecutor.schedule(() -> {
                    try { activeSocket.close(); } catch (Exception ignored) {}
                }, BT_CONNECT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
                socket.connect();
                timeoutTask.cancel(false);
                OutputStream out = socket.getOutputStream();
                out.write(bytes);
                out.flush();
                JSObject ret = new JSObject();
                ret.put("success", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Bluetooth print failed (" + address + "): " + e.getMessage(), e);
            } finally {
                if (timeoutTask != null) timeoutTask.cancel(false);
                if (socket != null) {
                    try { socket.close(); } catch (Exception ignored) {}
                }
            }
        });
    }

    // ── Self-Hosted APK Auto-Update ──────────────────────────────────────────

    @PluginMethod
    public void checkForAppUpdate(PluginCall call) {
        String manifestUrl = call.getString("manifestUrl");
        if (!isAllowedUpdateUrl(manifestUrl)) {
            call.reject("Invalid or non-HTTPS update manifest URL");
            return;
        }
        getBridge().execute(() -> {
            try {
                String body = httpGetString(manifestUrl.trim(), 8000);
                JSONObject manifest = new JSONObject(body);
                long latestCode = manifest.optLong("versionCode", 0);
                String latestName = manifest.optString("versionName", "");
                String apkUrl = manifest.optString("apkUrl", "");
                String sha256 = manifest.optString("sha256", "");
                String releaseNotes = manifest.optString("releaseNotes", "");

                PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
                long currentCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? info.getLongVersionCode()
                    : info.versionCode;
                String currentName = info.versionName != null ? info.versionName : "1.0.0";

                boolean updateAvailable = latestCode > currentCode && isAllowedUpdateUrl(apkUrl);
                JSObject ret = new JSObject();
                ret.put("updateAvailable", updateAvailable);
                ret.put("currentVersionCode", currentCode);
                ret.put("currentVersionName", currentName);
                ret.put("latestVersionCode", latestCode);
                ret.put("latestVersionName", latestName);
                ret.put("apkUrl", apkUrl);
                ret.put("sha256", sha256);
                ret.put("releaseNotes", releaseNotes);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Update check failed: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void downloadAndInstallUpdate(PluginCall call) {
        String apkUrl = call.getString("apkUrl");
        String expectedSha256 = call.getString("sha256", "");
        if (!isAllowedUpdateUrl(apkUrl)) {
            call.reject("Invalid or non-HTTPS APK URL");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !getContext().getPackageManager().canRequestPackageInstalls()) {
            Intent settingsIntent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName())
            );
            settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(settingsIntent);
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("permissionRequired", true);
            call.resolve(ret);
            return;
        }

        getBridge().execute(() -> {
            File updateDir = new File(getContext().getCacheDir(), "updates");
            if (!updateDir.exists()) updateDir.mkdirs();
            File apkFile = new File(updateDir, "order-it-up-update.apk");
            try {
                HttpURLConnection conn = (HttpURLConnection) new URL(apkUrl.trim()).openConnection();
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(30000);
                conn.setInstanceFollowRedirects(true);
                int status = conn.getResponseCode();
                if (status < 200 || status >= 300) {
                    call.reject("APK download failed (HTTP " + status + ")");
                    return;
                }
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(apkFile)) {
                    byte[] buffer = new byte[8192];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        digest.update(buffer, 0, read);
                        out.write(buffer, 0, read);
                    }
                    out.flush();
                } finally {
                    conn.disconnect();
                }
                if (expectedSha256 != null && !expectedSha256.trim().isEmpty()) {
                    String actual = bytesToHex(digest.digest());
                    if (!actual.equalsIgnoreCase(expectedSha256.trim())) {
                        apkFile.delete();
                        call.reject("APK checksum mismatch — download aborted for security");
                        return;
                    }
                }
                Uri apkUri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    apkFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(installIntent);
                JSObject ret = new JSObject();
                ret.put("started", true);
                ret.put("permissionRequired", false);
                call.resolve(ret);
            } catch (Exception e) {
                if (apkFile.exists()) apkFile.delete();
                call.reject("Update download/install failed: " + e.getMessage(), e);
            }
        });
    }

    private static boolean isAllowedUpdateUrl(String raw) {
        if (raw == null || raw.trim().isEmpty()) return false;
        String lower = raw.trim().toLowerCase();
        return lower.startsWith("https://")
            || lower.startsWith("http://localhost")
            || lower.startsWith("http://127.0.0.1");
    }

    private static String httpGetString(String urlStr, int timeoutMs) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setConnectTimeout(timeoutMs);
        conn.setReadTimeout(timeoutMs);
        conn.setRequestMethod("GET");
        conn.setRequestProperty("Accept", "application/json");
        try {
            int status = conn.getResponseCode();
            if (status < 200 || status >= 300) {
                throw new IllegalStateException("HTTP " + status);
            }
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
                return sb.toString();
            }
        } finally {
            conn.disconnect();
        }
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format("%02x", b));
        }
        return sb.toString();
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    private static Object[] toObjectArray(JSONArray arr) throws JSONException {
        Object[] result = new Object[arr.length()];
        for (int i = 0; i < arr.length(); i++) {
            Object v = arr.get(i);
            result[i] = (v == JSONObject.NULL) ? null : v;
        }
        return result;
    }

    private static String[] toStringArray(JSONArray arr) throws JSONException {
        String[] result = new String[arr.length()];
        for (int i = 0; i < arr.length(); i++) {
            Object v = arr.get(i);
            result[i] = (v == null || v == JSONObject.NULL) ? null : String.valueOf(v);
        }
        return result;
    }

    private synchronized SecretKey getOrCreateKeystoreKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (keyStore.containsAlias(KEYSTORE_ALIAS)) {
            return ((KeyStore.SecretKeyEntry) keyStore.getEntry(KEYSTORE_ALIAS, null)).getSecretKey();
        }
        KeyGenerator keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        keyGenerator.init(
            new KeyGenParameterSpec.Builder(
                KEYSTORE_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        );
        return keyGenerator.generateKey();
    }

    private String encryptWithKeystore(String plaintext) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKeystoreKey());
        byte[] iv = cipher.getIV();
        byte[] encrypted = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(encrypted, Base64.NO_WRAP);
    }

    private String decryptWithKeystore(String encoded) throws Exception {
        String[] parts = encoded.split(":", 2);
        if (parts.length != 2) throw new IllegalArgumentException("Malformed secure payload");
        byte[] iv = Base64.decode(parts[0], Base64.NO_WRAP);
        byte[] ciphertext = Base64.decode(parts[1], Base64.NO_WRAP);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKeystoreKey(), new GCMParameterSpec(128, iv));
        byte[] plain = cipher.doFinal(ciphertext);
        return new String(plain, StandardCharsets.UTF_8);
    }

    private static class PosSqliteHelper extends SQLiteOpenHelper {
        PosSqliteHelper(Context context) {
            super(context, DB_NAME, null, DB_VERSION);
        }

        @Override
        public void onConfigure(SQLiteDatabase db) {
            super.onConfigure(db);
            db.enableWriteAheadLogging();
        }

        @Override
        public void onCreate(SQLiteDatabase db) {
            // Schema migrations are managed explicitly by the TypeScript android-db layer
        }

        @Override
        public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
            // Managed by TypeScript local_migrations
        }
    }
}
