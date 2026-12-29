package uk.co.tayyibshah.magicvmachine;

import static org.junit.Assert.*;

import android.app.Instrumentation;
import android.content.Intent;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.webkit.WebView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.runner.lifecycle.ActivityLifecycleCallback;
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry;
import androidx.test.runner.lifecycle.Stage;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Exercises the packaged, unmodified WebView without remote debugging. */
@RunWith(AndroidJUnit4.class)
public class OpeningTest {
    private final Instrumentation driver = InstrumentationRegistry.getInstrumentation();
    private WebView web;

    private String evaluate(String script) throws InterruptedException {
        ArrayBlockingQueue<String> result = new ArrayBlockingQueue<>(1);
        driver.runOnMainSync(() -> web.evaluateJavascript(script, value ->
            result.offer(value == null ? "null" : value)));
        String value = result.poll(10, TimeUnit.SECONDS);
        assertNotNull("WebView stopped responding", value);
        return value;
    }

    private void waitFor(String check) throws InterruptedException {
        long end = SystemClock.uptimeMillis() + 45_000;
        while (SystemClock.uptimeMillis() < end) {
            if ("true".equals(evaluate("Boolean(" + check + ")"))) return;
            SystemClock.sleep(250);
        }
        fail("Timed out waiting for " + check + ". Page status " +
            evaluate("[document.readyState,window.Game?.currentState,window.smokeErrors," +
                "window.probe?.ctx?.state,window.probe?.bgm?.error?.code,window.probe?._sfxStatus?.click]"));
    }

    private void tapLearnToPlay() throws Exception {
        JSONArray xy = new JSONArray(evaluate("(() => {" +
            "const r=document.getElementById('btn-intro-continue').getBoundingClientRect();" +
            "return [(r.x+r.width/2)/innerWidth,(r.y+r.height/2)/innerHeight];})()"));
        int[] bounds = new int[4];
        driver.runOnMainSync(() -> {
            web.getLocationOnScreen(bounds);
            bounds[2] = web.getWidth();
            bounds[3] = web.getHeight();
        });
        float x = (float) (bounds[0] + bounds[2] * xy.getDouble(0));
        float y = (float) (bounds[1] + bounds[3] * xy.getDouble(1));
        long down = SystemClock.uptimeMillis();
        for (int action : new int[]{ MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP }) {
            MotionEvent event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, x, y, 0);
            event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            driver.sendPointerSync(event);
            event.recycle();
            SystemClock.sleep(60);
        }
    }

    @Test public void offlineOpening() throws Exception {
        assertEquals("uk.co.tayyibshah.magicvmachine", driver.getTargetContext().getPackageName());
        Intent start = new Intent(driver.getTargetContext(), MainActivity.class);
        start.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        // The title and splash paint continuously. startActivitySync waits
        // for the main queue to go idle, which need not happen in a game.
        // Wait for the real foreground activity and the playable DOM below.
        ArrayBlockingQueue<MainActivity> resumed = new ArrayBlockingQueue<>(1);
        ActivityLifecycleCallback observe = (activity, stage) -> {
            if (activity instanceof MainActivity && stage == Stage.RESUMED)
                resumed.offer((MainActivity) activity);
        };
        ActivityLifecycleMonitorRegistry.getInstance().addLifecycleCallback(observe);
        MainActivity game;
        try {
            driver.getTargetContext().startActivity(start);
            game = resumed.poll(45, TimeUnit.SECONDS);
            assertNotNull("Game activity never resumed", game);
        } finally {
            ActivityLifecycleMonitorRegistry.getInstance().removeLifecycleCallback(observe);
        }
        try {
            driver.runOnMainSync(() -> web = game.getBridge().getWebView());
            waitFor("window.Game?.canvas && Game.ctx && Capacitor.getPlatform()==='android'" +
                " && !window.__MVM_IOS_STORAGE__ && document.querySelector('#btn-intro-continue')?.textContent==='Learn to play'");
            evaluate("window.smokeErrors=[];" +
                "addEventListener('error',e=>smokeErrors.push(e.message));" +
                "addEventListener('unhandledrejection',e=>smokeErrors.push(String(e.reason)));" +
                "import(new URL('src/audio.js',document.baseURI).href).then(m=>window.probe=m.AudioMgr); true");
            waitFor("window.probe && document.querySelector('#btn-intro-continue').offsetWidth > 0");
            SystemClock.sleep(1500); // Let the Android splash and in-game entrance finish.
            tapLearnToPlay();
            String first = "Game._firstLaunchSession && Game._firstLaunchProgress?.roomId==='first-attack'" +
                " && document.querySelector('#first-launch-coach') && !document.querySelector('#intro-overlay')";
            waitFor(first + " && document.querySelector('#btn-settings').getClientRects().length===0");
            waitFor("probe._preferredFmt==='m4a' && probe._sfxBuffers.click?.duration > 0" +
                " && probe.bgm?.currentSrc.endsWith('.m4a') && !probe.bgm.error && probe.bgm.currentTime > 0");
            driver.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
            waitFor("document.querySelector('#modal-settings:not(.hidden)')");
            driver.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK);
            assertFalse("Back exited the tutorial", game.isFinishing() || game.isDestroyed());
            waitFor(first + " && document.querySelector('#modal-settings.hidden')");
            assertEquals("[]", evaluate("window.smokeErrors"));
            driver.runOnMainSync(() -> web.reload());
            waitFor("!window.probe && window.Game?.canvas && " + first);
            assertEquals("0", evaluate("JSON.parse(localStorage.getItem('mvm_first_launch_v1')).roomIndex"));
        } finally {
            driver.runOnMainSync(game::finish);
        }
    }
}
