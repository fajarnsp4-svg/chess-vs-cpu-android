package com.fajar.catur;

import android.annotation.SuppressLint;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebViewClient;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends AppCompatActivity {
    private WebView webView;
    private Process sfProcess;
    private OutputStream sfInput;
    private Thread sfReader;
    private final AtomicBoolean sfAlive = new AtomicBoolean(false);
    private volatile boolean sfStopping = false;
    private long lastProgressForward = 0;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        webView = findViewById(R.id.webview);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);

        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void uci(String cmd) {
                sendStockfish(cmd);
            }

            @JavascriptInterface
            public boolean isAvailable() {
                return sfAlive.get();
            }

            @JavascriptInterface
            public void restart() {
                startStockfish();
            }
        }, "stockfishBridge");

        // Serve assets over https://appassets.androidplatform.net/assets/ so Web Workers
        // (parallel Lazy SMP search) share a real origin with the main page.
        final WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                startStockfish();
            }
        });
        webView.setWebChromeClient(new WebChromeClient());
        webView.loadUrl("https://appassets.androidplatform.net/assets/index.html");

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });
    }

    /** Launch the bundled Stockfish 19 PIE binary from nativeLibraryDir (exec-permitted on Android 10+). */
    private void startStockfish() {
        if (sfAlive.get()) return;
        try {
            File exe = new File(getApplicationInfo().nativeLibraryDir, "libstockfish.so");
            if (!exe.exists() || !exe.canExecute()) return;
            final Process proc = new ProcessBuilder(exe.getAbsolutePath())
                    .redirectErrorStream(true)
                    .start();
            sfProcess = proc;
            sfInput = proc.getOutputStream();
            sfAlive.set(true);
            sfStopping = false;
            lastProgressForward = 0;
            sfReader = new Thread(() -> {
                try (BufferedReader reader = new BufferedReader(
                        new InputStreamReader(proc.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        forwardLine(line);
                    }
                } catch (Exception ignored) {
                } finally {
                    sfAlive.set(false);
                    if (!sfStopping) {
                        runOnUiThread(() -> {
                            if (webView != null) webView.evaluateJavascript(
                                    "if(typeof window.stockfishDied==='function') window.stockfishDied();", null);
                        });
                    }
                }
            }, "stockfish-reader");
            sfReader.start();
        } catch (Exception ignored) {
            sfAlive.set(false);
        }
    }

    private synchronized void sendStockfish(String cmd) {
        if (!sfAlive.get() || sfInput == null || cmd == null) return;
        String clean = cmd.replace('\r', ' ').replace('\n', ' ').trim();
        if (clean.isEmpty()) return;
        try {
            sfInput.write((clean + "\n").getBytes(StandardCharsets.UTF_8));
            sfInput.flush();
        } catch (Exception e) {
            sfAlive.set(false);
        }
    }

    private void forwardLine(String line) {
        if (line == null || line.isEmpty()) return;
        // Baris akhir tiap kedalaman (score + pv) selalu diteruskan untuk early-stop;
        // currmove diteruskan ~3x/detik agar UI menampilkan progres berpikir.
        if (line.startsWith("info ")) {
            boolean complete = line.contains(" score ") && line.contains(" pv ");
            boolean currmove = line.contains(" currmove ");
            if (!complete && !currmove) return;
            if (currmove) {
                long now = System.currentTimeMillis();
                if (now - lastProgressForward < 300) return;
                lastProgressForward = now;
            }
        }
        final String js = "if(typeof window.stockfishLine==='function') window.stockfishLine("
                + JSONObject.quote(line) + ");";
        runOnUiThread(() -> {
            if (webView != null) webView.evaluateJavascript(js, null);
        });
    }

    @Override
    protected void onPause() {
        // Hentikan pencarian Stockfish SEGERA saat masuk background agar Android tidak
        // membunuh child process CPU-tinggi (phantom process killer) beserta app ini.
        // 'stop' dikirim langsung dari Java; JS onAppPause menandai promise dibatalkan
        // sehingga hasil basi tidak dipakai dan pencarian dilanjutkan saat app kembali.
        sendStockfish("stop");
        if (webView != null) {
            webView.evaluateJavascript(
                    "if(typeof window.onAppPause==='function') window.onAppPause();", null);
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.evaluateJavascript(
                    "if(typeof window.onAppResume==='function') window.onAppResume();", null);
        }
    }

    @Override
    protected void onDestroy() {
        sfStopping = true;
        sendStockfish("quit");
        sfAlive.set(false);
        if (sfProcess != null) {
            sfProcess.destroy();
            sfProcess = null;
        }
        if (sfReader != null) {
            sfReader.interrupt();
            sfReader = null;
        }
        sfInput = null;
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
