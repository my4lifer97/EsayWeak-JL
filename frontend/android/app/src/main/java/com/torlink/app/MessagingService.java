package com.torlink.app;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.google.firebase.messaging.RemoteMessage;

// Shows notifications that arrive while the app isn't in front. Firebase would show them by itself,
// but outside any group, and Android 16 then groups them on its own and silences every one after the
// first. In a group of the app's, each one is heard.
public class MessagingService extends com.capacitorjs.plugins.pushnotifications.MessagingService {

    private static final String GROUP = "torlink";
    // Made by src/app/push.ts, in the person's language.
    private static final String CHANNEL = "torlink";

    @Override
    public void handleIntent(Intent intent) {
        if (MainActivity.inFront || !show(intent)) super.handleIntent(intent);
    }

    // False: not a notification of ours, or the phone has no place for it yet; Firebase handles it.
    private boolean show(Intent intent) {
        if (!"com.google.android.c2dm.intent.RECEIVE".equals(intent.getAction()) || intent.getExtras() == null) return false;
        RemoteMessage message = new RemoteMessage(intent.getExtras());
        RemoteMessage.Notification notification = message.getNotification();
        String id = message.getMessageId();
        if (notification == null || id == null) return false;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL) == null) return false;

        // The push plugin reads a tap from these (handleOnNewIntent), then src/app/push.ts opens the url.
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        Intent openMessage = new Intent(open).putExtra("google.message_id", id).putExtra("url", message.getData().get("url"));
        // The group's own line first, so Android never sees one without it.
        manager.notify(GROUP, 0, builder(0, open)
            .setGroupSummary(true)
            .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
            .build());
        // The id as tag: a message delivered twice is shown once.
        manager.notify(id, 0, builder(id.hashCode(), openMessage)
            .setContentTitle(notification.getTitle())
            .setContentText(notification.getBody())
            .setStyle(new NotificationCompat.BigTextStyle().bigText(notification.getBody()))
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .build());
        return true;
    }

    private NotificationCompat.Builder builder(int request, Intent open) {
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(ContextCompat.getColor(this, R.color.notification))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setGroup(GROUP)
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(this, request, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }
}
