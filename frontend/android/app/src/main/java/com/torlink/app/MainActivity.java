package com.torlink.app;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    // Whether the app is in front, so notifications are left to its own banner (MessagingService).
    static volatile boolean inFront = false;

    @Override
    public void onResume() {
        super.onResume();
        inFront = true;
    }

    @Override
    public void onPause() {
        inFront = false;
        super.onPause();
    }
}
