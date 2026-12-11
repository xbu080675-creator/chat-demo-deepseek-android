from pathlib import Path
import sys, re, xml.etree.ElementTree as ET
root = Path(sys.argv[1])
version = sys.argv[2]
if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version):
    raise ValueError('Invalid version')
major, minor, patch = map(int, version.split('.'))
if minor >= 1000 or patch >= 1000:
    raise ValueError('Invalid version components')
code = major * 1000000 + minor * 1000 + patch
if not 1 <= code <= 2100000000:
    raise ValueError('Invalid Android versionCode')
# Shizuku API 13.1.5 declares minSdk 24. Align the generated Capacitor
# project rather than overriding the library manifest and risking runtime failure.
variables = root / 'variables.gradle'
v = variables.read_text()
v, count = re.subn(r'(minSdkVersion\s*=\s*)(\d+)', lambda m: m.group(1) + str(max(24, int(m.group(2)))), v)
assert count == 1, 'Expected one Capacitor minSdkVersion declaration'
variables.write_text(v)
gradle = root / 'app/build.gradle'
s = gradle.read_text()
s, n = re.subn(r'versionCode\s+\d+', 'versionCode '+str(code), s)
assert n == 1
s, n = re.subn(r'versionName\s+["\'][^"\']+["\']', 'versionName "'+version+'"', s)
assert n == 1
s += '\n\ndependencies { implementation "com.squareup.okhttp3:okhttp:4.12.0" }\n'
s += '\n\ndependencies { implementation "dev.rikka.shizuku:api:13.1.5"; implementation "dev.rikka.shizuku:provider:13.1.5" }\n'
s += '\n\nrepositories { maven { url "https://jitpack.io"; content { includeGroup "com.github.MuntashirAkon"; includeGroup "com.github.MuntashirAkon.spake2-java" } } }\n'
s += '\n\ndependencies { implementation "com.github.MuntashirAkon:libadb-android:3.1.1"; implementation "org.conscrypt:conscrypt-android:2.5.3"; implementation "org.bouncycastle:bcpkix-jdk15to18:1.81" }\n'
s += '\n\nandroid { packagingOptions { resources { excludes += ["META-INF/versions/9/OSGI-INF/MANIFEST.MF", "META-INF/DEPENDENCIES", "META-INF/LICENSE", "META-INF/LICENSE.txt", "META-INF/NOTICE", "META-INF/NOTICE.txt"] } } }\n'
s += '\n\ndependencies { testImplementation "junit:junit:4.13.2"; testImplementation "org.json:json:20240303"; testImplementation "com.squareup.okhttp3:mockwebserver:4.12.0"; testImplementation "com.squareup.okhttp3:okhttp-tls:4.12.0" }\n'
gradle.write_text(s)
manifest = root / 'app/src/main/AndroidManifest.xml'
ns = 'http://schemas.android.com/apk/res/android'
ET.register_namespace('android', ns)
doc = ET.parse(manifest)
top = doc.getroot()
a = '{'+ns+'}'
if not any(x.get(a+'name') == 'android.permission.RECORD_AUDIO' for x in top.findall('uses-permission')):
    top.insert(0, ET.Element('uses-permission', {a+'name':'android.permission.RECORD_AUDIO'}))
for permission in ['android.permission.FOREGROUND_SERVICE', 'android.permission.FOREGROUND_SERVICE_DATA_SYNC', 'android.permission.WAKE_LOCK', 'android.permission.POST_NOTIFICATIONS', 'android.permission.REQUEST_INSTALL_PACKAGES']:
    if not any(x.get(a+'name') == permission for x in top.findall('uses-permission')):
        top.insert(0, ET.Element('uses-permission', {a+'name':permission}))
app = top.find('application')
update_provider = ET.SubElement(app, 'provider', {a+'name':'.UpdateFileProvider', a+'authorities':'${applicationId}.updates', a+'exported':'false', a+'grantUriPermissions':'true'})
ET.SubElement(update_provider, 'meta-data', {a+'name':'android.support.FILE_PROVIDER_PATHS', a+'resource':'@xml/update_paths'})
update_xml = root / 'app/src/main/res/xml'
update_xml.mkdir(parents=True, exist_ok=True)
(update_xml / 'update_paths.xml').write_text('<paths xmlns:android="http://schemas.android.com/apk/res/android"><cache-path name="verified_update" path="verified-updates/" /></paths>')
ET.SubElement(app, 'provider', {
    a+'name':'rikka.shizuku.ShizukuProvider',
    a+'authorities':'${applicationId}.shizuku',
    a+'multiprocess':'false', a+'enabled':'true', a+'exported':'true',
    a+'permission':'android.permission.INTERACT_ACROSS_USERS_FULL',
})
ET.SubElement(app, 'service', {a+'name':'.LocalAdbService', a+'exported':'false', a+'process':':local_adb', a+'stopWithTask':'true'})
ET.SubElement(app, 'service', {
    a+'name':'.GenerationForegroundService',
    a+'exported':'false',
    a+'foregroundServiceType':'dataSync',
    a+'stopWithTask':'false',
})
app.set(a+'allowBackup', 'false')
app.set(a+'icon', '@drawable/chat_demo_icon')
app.set(a+'roundIcon', '@drawable/chat_demo_icon')
activity = app.find('activity')
activity.set(a+'windowSoftInputMode', 'adjustResize')
doc.write(manifest, encoding='utf-8', xml_declaration=True)
styles = root / 'app/src/main/res/values/styles.xml'
doc = ET.parse(styles)
for style in doc.getroot().findall('style'):
    if style.get('name') in ('AppTheme.NoActionBar','AppTheme.NoActionBarLaunch'):
        for name, value in [('android:windowLightStatusBar','true'),('android:statusBarColor','#00000000'),('android:navigationBarColor','#00000000'),('android:windowLightNavigationBar','true')]:
            item = next((x for x in style.findall('item') if x.get('name') == name), None)
            if item is None: item = ET.SubElement(style, 'item', {'name':name})
            item.text = value
doc.write(styles, encoding='utf-8', xml_declaration=True)
# Android 15+ uses edge-to-edge; the native root applies safe insets once.
draw = styles.parent.parent / 'drawable'
draw.mkdir(exist_ok=True)
(draw / 'chat_demo_icon.xml').write_text("""<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
<path android:fillColor="#4F6EF7" android:pathData="M0,0h108v108h-108z"/>
<path android:fillColor="#FFFFFF" android:pathData="M29,32h50a8,8 0,0 1,8 8v27a8,8 0,0 1,-8 8h-24l-19,13v-13h-7a8,8 0,0 1,-8 -8v-27a8,8 0,0 1,8 -8z"/>
<path android:strokeColor="#4F6EF7" android:strokeWidth="5" android:strokeLineCap="round" android:pathData="M36,48h36M36,60h24"/>
</vector>""")
java = root / 'app/src/main/java/io/github/xbu080675/chatdemo'
java.mkdir(parents=True, exist_ok=True)
(java / 'MainActivity.java').write_text("""package io.github.xbu080675.chatdemo;
import android.os.Bundle;
import android.content.res.Configuration;
import androidx.core.view.WindowCompat;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.graphics.Insets;
import android.view.View;
import android.os.Build;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override public void onCreate(Bundle savedInstanceState) {
    registerPlugin(ChatDemoBarsPlugin.class);
    registerPlugin(ChatDemoModelsPlugin.class);
    registerPlugin(ChatDemoChatPlugin.class);
    registerPlugin(ChatDemoBillingPlugin.class);
    registerPlugin(ChatDemoHarnessPlugin.class);
    registerPlugin(ChatDemoDevicePlugin.class);
    registerPlugin(ChatDemoAdbPlugin.class);
    registerPlugin(ChatDemoVaultPlugin.class);
    registerPlugin(ChatDemoUpdatePlugin.class);
    super.onCreate(savedInstanceState);
    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    // Keep the entire WebView (including portals) inside the usable region. The
    // native root paints behind transparent system bars; apply union of bars,
    // cutout and IME, not the sum. Do not also add a CSS system-bar inset.
    View content = findViewById(android.R.id.content);
    ViewCompat.setOnApplyWindowInsetsListener(content, (view, insets) -> {
      Insets safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
      Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
      int left = Math.max(safe.left, ime.left), top = Math.max(safe.top, ime.top);
      int right = Math.max(safe.right, ime.right), bottom = Math.max(safe.bottom, ime.bottom);
      if (view.getPaddingLeft()!=left || view.getPaddingTop()!=top || view.getPaddingRight()!=right || view.getPaddingBottom()!=bottom) {
        view.setPadding(left, top, right, bottom);
      }
      return WindowInsetsCompat.CONSUMED;
    });
    ViewCompat.requestApplyInsets(content);
    boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    ChatDemoBarsPlugin.apply(this, dark);
    getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
      @Override public void handleOnBackPressed() {
        if (getBridge() == null || getBridge().getWebView() == null) { moveTaskToBack(true); return; }
        getBridge().getWebView().evaluateJavascript("!window.dispatchEvent(new Event('chat-demo:back',{cancelable:true}))", value -> {
          if (!"true".equals(value) && !isFinishing()) moveTaskToBack(true);
        });
      }
    });
  }
  @Override public void onPause() {
    emitLifecycle("chat-demo:pause");
    super.onPause();
  }
  @Override public void onResume() {
    super.onResume();
    emitLifecycle("chat-demo:resume");
  }
  private void emitLifecycle(String event) {
    if (getBridge() != null && getBridge().getWebView() != null) {
      getBridge().getWebView().evaluateJavascript("window.dispatchEvent(new Event('" + event + "'))", null);
    }
  }
}
""")
(java / 'ChatDemoBarsPlugin.java').write_text("""package io.github.xbu080675.chatdemo;
import android.app.Activity;
import android.graphics.Color;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
@CapacitorPlugin(name = "ChatDemoBars")
public class ChatDemoBarsPlugin extends Plugin {
  public static void apply(Activity activity, boolean dark) {
    Window window = activity.getWindow();
    int color = dark ? Color.rgb(25, 29, 37) : Color.rgb(248, 249, 252);
    window.getDecorView().setBackgroundColor(color);
    android.view.View content = activity.findViewById(android.R.id.content);
    if (content != null) content.setBackgroundColor(color);
    window.setStatusBarColor(Color.TRANSPARENT);
    window.setNavigationBarColor(Color.TRANSPARENT);
    if (android.os.Build.VERSION.SDK_INT >= 29) {
      window.setStatusBarContrastEnforced(false);
      window.setNavigationBarContrastEnforced(false);
    }
    WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
    controller.setAppearanceLightStatusBars(!dark);
    controller.setAppearanceLightNavigationBars(!dark);
  }
  @PluginMethod public void setTheme(PluginCall call) {
    getActivity().runOnUiThread(() -> {
      apply(getActivity(), Boolean.TRUE.equals(call.getBoolean("dark", false)));
      call.resolve();
    });
  }
}
""")

(java / 'ChatDemoModelsPlugin.java').write_text((Path(__file__).parent / 'ChatDemoModelsPlugin.java').read_text())

(java / 'ChatDemoChatPlugin.java').write_text((Path(__file__).parent / 'ChatDemoChatPlugin.java').read_text())

(java / 'GenerationForegroundService.java').write_text((Path(__file__).parent / 'GenerationForegroundService.java').read_text())

(java / 'ChatDemoBillingPlugin.java').write_text((Path(__file__).parent / 'ChatDemoBillingPlugin.java').read_text())

(java / 'ChatDemoHarnessPlugin.java').write_text((Path(__file__).parent / 'ChatDemoHarnessPlugin.java').read_text())

(java / 'ChatDemoDevicePlugin.java').write_text((Path(__file__).parent / 'ChatDemoDevicePlugin.java').read_text())

(java / 'RuntimeFiles.java').write_text((Path(__file__).parent / 'RuntimeFiles.java').read_text())

for filename in ['ApiKeyVault.java', 'ChatDemoVaultPlugin.java', 'HarnessProviderProbe.java', 'HarnessTaskJournal.java', 'HarnessToolPolicy.java', 'HarnessUsageAccumulator.java', 'DeviceReadService.java', 'HarnessMcpDiscovery.java', 'HarnessMcpRelay.java', 'HarnessOfflineRelayFixture.java', 'RuntimeStorage.java', 'ChatDemoUpdatePlugin.java', 'UpdateFileProvider.java', 'LocalAdbService.java', 'ChatDemoAdbPlugin.java']:
    (java / filename).write_text((Path(__file__).parent / filename).read_text())

# JVM test uses real TLS and JSON, not Android stub implementations or paid APIs.
test_java = root / 'app/src/test/java/io/github/xbu080675/chatdemo'
test_java.mkdir(parents=True, exist_ok=True)
(test_java / 'HarnessMcpTransportTest.java').write_text((Path(__file__).parent / 'harness/HarnessMcpTransportTest.java').read_text())

(test_java / 'HarnessProviderRelayTest.java').write_text((Path(__file__).parent / 'harness/HarnessProviderRelayTest.java').read_text())
(test_java / 'RuntimeStorageTest.java').write_text((Path(__file__).parent / 'harness/RuntimeStorageTest.java').read_text())
