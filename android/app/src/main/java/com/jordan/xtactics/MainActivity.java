package com.jordan.xtactics;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * XTactics main activity.
 * Besides xtactics:// deep links (handled by @capacitor/app), this lets people use
 * Android's "Share -> XTactics" on a text message that contains an XTactics code:
 * the shared text is turned into an xtactics://o?d=... VIEW intent, so the web app
 * receives it through the normal appUrlOpen / getLaunchUrl path.
 */
public class MainActivity extends BridgeActivity {
    private static final Pattern TOKEN = Pattern.compile("XT1[zj][A-Za-z0-9_-]{8,}");

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppSettingsPlugin.class);
        registerPlugin(CompassSensorPlugin.class);
        Intent view = toViewIntent(getIntent());
        if (view != null) setIntent(view);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onNewIntent(Intent intent) {
        Intent view = toViewIntent(intent);
        super.onNewIntent(view != null ? view : intent);
    }

    private static Intent toViewIntent(Intent in) {
        if (in == null || !Intent.ACTION_SEND.equals(in.getAction())) return null;
        CharSequence text = in.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (text == null) return null;
        Matcher m = TOKEN.matcher(text);
        if (!m.find()) return null;
        return new Intent(Intent.ACTION_VIEW, Uri.parse("xtactics://o?d=" + m.group()));
    }
}
