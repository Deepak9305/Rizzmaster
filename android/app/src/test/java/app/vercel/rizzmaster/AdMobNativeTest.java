package app.vercel.rizzmaster;

import static org.junit.Assert.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import androidx.appcompat.app.AppCompatActivity;
import androidx.lifecycle.Lifecycle;
import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.getcapacitor.community.admob.helpers.RewardedAdShowCallback;
import com.getcapacitor.community.admob.interstitial.AdInterstitialExecutor;
import com.getcapacitor.community.admob.interstitial.InterstitialAdCallbackAndListeners;
import com.getcapacitor.community.admob.interstitial.InterstitialAdPluginPluginEvent;
import com.getcapacitor.community.admob.rewarded.RewardAdPluginEvents;
import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.rewarded.RewardItem;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.initialization.OnInitializationCompleteListener;
import com.google.android.gms.ads.initialization.InitializationStatus;
import com.google.android.ump.*;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.mockito.MockedStatic;

public class AdMobNativeTest {
    @Test public void lateMediatedRewardResolvesOnlyTheOriginalShowCall() {
        PluginCall original = mock(PluginCall.class);
        PluginCall next = mock(PluginCall.class);
        List<String> events = new ArrayList<>();
        Runnable closed = mock(Runnable.class);
        RewardedAdShowCallback first = new RewardedAdShowCallback(original, RewardAdPluginEvents.INSTANCE,
            RewardAdPluginEvents.Rewarded, (event, value) -> events.add(event), closed);
        first.onAdImpression();
        first.onAdDismissedFullScreenContent();
        verify(closed, times(1)).run();
        RewardedAdShowCallback second = new RewardedAdShowCallback(next, RewardAdPluginEvents.INSTANCE,
            RewardAdPluginEvents.Rewarded, (event, value) -> events.add(event), () -> {});
        RewardItem reward = mock(RewardItem.class);
        when(reward.getAmount()).thenReturn(5);
        when(reward.getType()).thenReturn("credits");
        first.onUserEarnedReward(reward);
        first.onUserEarnedReward(reward);
        verify(original, times(1)).resolve(any(JSObject.class));
        verify(next, never()).resolve(any(JSObject.class));
        assertTrue(events.contains("onRewardedVideoAdSdkImpression"));
        assertEquals(1, java.util.Collections.frequency(events, RewardAdPluginEvents.Rewarded));
        second.onAdFailedToShowFullScreenContent(new AdError(1, "test failure", "test"));
        second.onUserEarnedReward(reward);
        verify(next, never()).resolve(any(JSObject.class));
    }

    @Test public void supersededInterstitialLoadCannotOverwriteCurrentNativeCache() {
        final String id = "test-ad-unit";
        InterstitialAd current = mock(InterstitialAd.class);
        InterstitialAd stale = mock(InterstitialAd.class);
        when(current.getAdUnitId()).thenReturn(id);
        when(stale.getAdUnitId()).thenReturn(id);
        PluginCall accepted = mock(PluginCall.class);
        PluginCall rejected = mock(PluginCall.class);
        List<String> events = new ArrayList<>();
        try {
            InterstitialAdCallbackAndListeners.INSTANCE.getInterstitialAdLoadCallback(accepted,
                (event, value) -> events.add(event), () -> true).onAdLoaded(current);
            InterstitialAdCallbackAndListeners.INSTANCE.getInterstitialAdLoadCallback(rejected,
                (event, value) -> events.add(event), () -> false).onAdLoaded(stale);
            assertSame(current, AdInterstitialExecutor.preparedAds.get(id));
            verify(accepted).resolve(any(JSObject.class));
            verify(rejected).reject("Interstitial load was superseded", "AD_LOAD_SUPERSEDED");
            assertEquals(1, java.util.Collections.frequency(events, InterstitialAdPluginPluginEvent.Loaded));
        } finally {
            AdInterstitialExecutor.preparedAds.remove(id);
            AdInterstitialExecutor.preparedAdExpirations.remove(id);
            AdInterstitialExecutor.lastPreparedAdId = null;
        }
    }

    @Test public void lateInterstitialDismissalCannotFinishTheNextPresentation() {
        final String id = "test-interstitial-presentations";
        AppCompatActivity activity = mock(AppCompatActivity.class);
        doAnswer(i -> { i.getArgument(0, Runnable.class).run(); return null; }).when(activity).runOnUiThread(any());
        InterstitialAd old = mock(InterstitialAd.class);
        InterstitialAd next = mock(InterstitialAd.class);
        List<String> events = new ArrayList<>();
        AdInterstitialExecutor executor = new AdInterstitialExecutor(() -> activity, () -> activity,
            (event, value) -> events.add(event), "test", InterstitialAdCallbackAndListeners.INSTANCE);
        PluginCall firstCall = mock(PluginCall.class);
        PluginCall nextCall = mock(PluginCall.class);
        when(firstCall.getString("adId")).thenReturn(id);
        when(nextCall.getString("adId")).thenReturn(id);
        try {
            AdInterstitialExecutor.preparedAds.put(id, old);
            executor.showInterstitial(firstCall, (event, value) -> events.add(event));
            org.mockito.ArgumentCaptor<FullScreenContentCallback> oldCb = org.mockito.ArgumentCaptor.forClass(FullScreenContentCallback.class);
            verify(old).setFullScreenContentCallback(oldCb.capture());
            AdInterstitialExecutor.preparedAds.put(id, next);
            executor.showInterstitial(nextCall, (event, value) -> events.add(event));
            org.mockito.ArgumentCaptor<FullScreenContentCallback> nextCb = org.mockito.ArgumentCaptor.forClass(FullScreenContentCallback.class);
            verify(next).setFullScreenContentCallback(nextCb.capture());
            oldCb.getValue().onAdDismissedFullScreenContent();
            assertFalse(events.contains(InterstitialAdPluginPluginEvent.INSTANCE.getDismissed()));
            assertSame(next, AdInterstitialExecutor.preparedAds.get(id));
            nextCb.getValue().onAdShowedFullScreenContent();
            nextCb.getValue().onAdDismissedFullScreenContent();
            assertEquals(1, java.util.Collections.frequency(events, InterstitialAdPluginPluginEvent.INSTANCE.getDismissed()));
        } finally {
            AdInterstitialExecutor.preparedAds.remove(id);
            AdInterstitialExecutor.preparedAdExpirations.remove(id);
            AdInterstitialExecutor.lastPreparedAdId = null;
        }
    }

    @Test public void presentationRequiresResumedHostAndNativeWindowFocus() throws Exception {
        AppCompatActivity activity = mock(AppCompatActivity.class);
        Lifecycle lifecycle = mock(Lifecycle.class);
        when(activity.getLifecycle()).thenReturn(lifecycle);
        doAnswer(i -> { i.getArgument(0, Runnable.class).run(); return null; }).when(activity).runOnUiThread(any());
        AdsStartupPlugin plugin = new AdsStartupPlugin() {
            @Override public AppCompatActivity getActivity() { return activity; }
        };
        for (Lifecycle.State state : new Lifecycle.State[] {Lifecycle.State.STARTED, Lifecycle.State.RESUMED}) {
            for (boolean focused : new boolean[] {false, true}) {
                when(lifecycle.getCurrentState()).thenReturn(state);
                when(activity.hasWindowFocus()).thenReturn(focused);
                PluginCall call = mock(PluginCall.class);
                plugin.getPresentationState(call);
                org.mockito.ArgumentCaptor<JSObject> result = org.mockito.ArgumentCaptor.forClass(JSObject.class);
                verify(call).resolve(result.capture());
                assertEquals(state == Lifecycle.State.RESUMED && focused, result.getValue().getBoolean("hostInteractive"));
            }
        }
    }
    @Test public void startupWaitsForSdkAndDoesNotRequireBannerLayout() throws Exception {
        AppCompatActivity activity = mock(AppCompatActivity.class);
        Context context = mock(Context.class);
        ConsentInformation consent = mock(ConsentInformation.class);
        when(consent.canRequestAds()).thenReturn(true);
        when(consent.getPrivacyOptionsRequirementStatus()).thenReturn(ConsentInformation.PrivacyOptionsRequirementStatus.NOT_REQUIRED);
        doAnswer(i -> { i.getArgument(0, Runnable.class).run(); return null; }).when(activity).runOnUiThread(any());
        List<JSObject> states = new ArrayList<>();
        AdsStartupPlugin plugin = new AdsStartupPlugin() {
            @Override public AppCompatActivity getActivity() { return activity; }
            @Override public Context getContext() { return context; }
            @Override protected void notifyListeners(String event, JSObject state, boolean retained) { states.add(state); }
        };
        try (MockedStatic<UserMessagingPlatform> ump = mockStatic(UserMessagingPlatform.class);
             MockedStatic<MobileAds> sdk = mockStatic(MobileAds.class)) {
            ump.when(() -> UserMessagingPlatform.getConsentInformation(context)).thenReturn(consent);
            AtomicReference<OnInitializationCompleteListener> callback = new AtomicReference<>();
            sdk.when(() -> MobileAds.initialize(eq(context), any())).thenAnswer(i -> { callback.set(i.getArgument(1)); return null; });
            PluginCall call = mock(PluginCall.class);
            plugin.start(call);
            plugin.start(mock(PluginCall.class));
            sdk.verify(() -> MobileAds.initialize(eq(context), any()), times(1));
            verify(consent, times(1)).requestConsentInfoUpdate(eq(activity), any(), any(), any());
            assertNotNull(callback.get());
            verify(activity, never()).findViewById(anyInt());
            org.mockito.ArgumentCaptor<JSObject> result = org.mockito.ArgumentCaptor.forClass(JSObject.class);
            verify(call).resolve(result.capture());
            assertFalse(result.getValue().getBoolean("sdkReady"));
            callback.get().onInitializationComplete(mock(InitializationStatus.class));
            assertTrue(states.get(states.size()-1).getBoolean("sdkReady"));
            // UMP's update can finish after a permitted preload is already in flight.
            when(consent.getConsentStatus()).thenReturn(ConsentInformation.ConsentStatus.OBTAINED);
            org.mockito.ArgumentCaptor<ConsentInformation.OnConsentInfoUpdateSuccessListener> update =
                org.mockito.ArgumentCaptor.forClass(ConsentInformation.OnConsentInfoUpdateSuccessListener.class);
            verify(consent).requestConsentInfoUpdate(eq(activity), any(), update.capture(), any());
            ump.when(() -> UserMessagingPlatform.loadAndShowConsentFormIfRequired(eq(activity), any()))
                .thenAnswer(i -> {
                    i.getArgument(1, ConsentForm.OnConsentFormDismissedListener.class).onConsentFormDismissed(null);
                    return null;
                });
            update.getValue().onConsentInfoUpdateSuccess();
            ump.verify(() -> UserMessagingPlatform.loadAndShowConsentFormIfRequired(eq(activity), any()));
            for (JSObject state : states) assertFalse(state.getBoolean("formOpen"));
            assertFalse(states.get(states.size()-1).getBoolean("busy"));
            sdk.verify(() -> MobileAds.initialize(eq(context), any()), times(1));
        }
    }

    @Test public void deniedPermissionDoesNotInitializeSdkAndRequiredFormIsSerialized() {
        AppCompatActivity activity = mock(AppCompatActivity.class);
        Context context = mock(Context.class);
        ConsentInformation consent = mock(ConsentInformation.class);
        when(consent.getPrivacyOptionsRequirementStatus()).thenReturn(ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED);
        doAnswer(i -> { i.getArgument(0, Runnable.class).run(); return null; }).when(activity).runOnUiThread(any());
        AdsStartupPlugin plugin = new AdsStartupPlugin() {
            @Override public AppCompatActivity getActivity() { return activity; }
            @Override public Context getContext() { return context; }
            @Override protected void notifyListeners(String event, JSObject state, boolean retained) {}
        };
        AtomicReference<ConsentInformation.OnConsentInfoUpdateSuccessListener> success = new AtomicReference<>();
        doAnswer(i -> { success.set(i.getArgument(2)); return null; }).when(consent).requestConsentInfoUpdate(any(), any(), any(), any());
        try (MockedStatic<UserMessagingPlatform> ump = mockStatic(UserMessagingPlatform.class);
             MockedStatic<MobileAds> sdk = mockStatic(MobileAds.class)) {
            ump.when(() -> UserMessagingPlatform.getConsentInformation(context)).thenReturn(consent);
            plugin.start(mock(PluginCall.class));
            success.get().onConsentInfoUpdateSuccess();
            plugin.start(mock(PluginCall.class));
            plugin.showPrivacyOptions(mock(PluginCall.class));
            ump.verify(() -> UserMessagingPlatform.loadAndShowConsentFormIfRequired(eq(activity), any()), times(1));
            ump.verify(() -> UserMessagingPlatform.showPrivacyOptionsForm(any(), any()), never());
            sdk.verifyNoInteractions();
        }
    }

    @Test public void unavailableActivityRejectsWithoutSdkWork() {
        AdsStartupPlugin plugin = new AdsStartupPlugin() {
            @Override public AppCompatActivity getActivity() { return null; }
        };
        PluginCall call = mock(PluginCall.class);
        plugin.start(call);
        verify(call).reject("Ads activity is unavailable");
    }
}
