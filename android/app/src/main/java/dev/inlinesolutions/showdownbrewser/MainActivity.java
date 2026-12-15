package dev.inlinesolutions.showdownbrewser;

import android.graphics.Color;
import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

/**
 * The app's one screen: the WebGL stage, in portrait, under the status bar (Capacitor's SystemBars
 * hands the page the safe-area insets). The system's back gesture goes to the page as the controller's
 * B (an Escape key press, see console-keys.ts): it closes a sheet, steps back a choice or goes back a
 * screen, as the back arrows do.
 */
public class MainActivity extends BridgeActivity {

    private static final String PRESS_BACK =
        "['keydown','keyup'].forEach(function(t){window.dispatchEvent(new KeyboardEvent(t,{key:'Escape',code:'Escape',bubbles:true}));});";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // The page's own background (PhoneTheme's bg) while it loads, not a white or black flash.
        getBridge().getWebView().setBackgroundColor(Color.parseColor("#eef0fb"));
        // Older WebViews (Chromium < 140) are laid out inside the system bars rather than under them: the
        // window shows there, in the header's purple so the status bar's light icons read on it.
        getWindow().getDecorView().setBackgroundColor(Color.parseColor("#5a32c8"));
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                getBridge().getWebView().evaluateJavascript(PRESS_BACK, null);
            }
        });
    }
}
