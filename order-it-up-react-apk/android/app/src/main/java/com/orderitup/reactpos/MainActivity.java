package com.orderitup.reactpos;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OrderItUpNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
