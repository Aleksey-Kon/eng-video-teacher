package com.engvideoteacher

import android.graphics.Matrix
import android.net.Uri
import android.view.TextureView
import android.widget.FrameLayout
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.common.*
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.FilteringMediaSource
import androidx.media3.exoplayer.source.MergingMediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.datasource.DefaultDataSource
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import org.json.JSONObject
import java.io.File

class PlaybackManager : SimpleViewManager<PlaybackView>() {
    override fun getName() = "StudyVideo"
    override fun createViewInstance(context: ThemedReactContext) = PlaybackView(context)

    @ReactProp(name = "command")
    fun applyCommand(view: PlaybackView, value: String?) {
        if (value != null) view.applyCommand(JSONObject(value))
    }

    override fun onDropViewInstance(view: PlaybackView) {
        view.dispose()
        super.onDropViewInstance(view)
    }
}

@androidx.media3.common.util.UnstableApi
class PlaybackView(private val react: ThemedReactContext) :
    FrameLayout(react), LifecycleEventListener, Runnable {

    private data class Clip(val lang: String, val start: Long, val end: Long) {
        constructor(json: JSONObject) : this(
            json.getString("lang"), json.getLong("start").coerceAtLeast(0), json.optLong("end", -1)
        )
    }

    private var videoId = ""
    private var uri = Uri.EMPTY
    private var serial = -1
    private var closed = false
    private var wanted = false
    private var speed = 1f
    private var target: Clip? = null
    private var next: Clip? = null
    private var pauseMs = 0L
    private var inGap = false
    private var preloadEnabled = true
    private val factory = ProgressiveMediaSource.Factory(DefaultDataSource.Factory(react))

    // Two attached surfaces let Media3 decode the first frame without disturbing the current one.
    // The second player exists only while there is another clip in the repeat sequence.
    private inner class Slot : Player.Listener {
        val surface = TextureView(react)
        val player = ExoPlayer.Builder(react)
            .setLoadControl(DefaultLoadControl.Builder()
                .setBufferDurationsMs(3000, 9000, 250, 600)
                .setBackBuffer(3000, true)
                .build())
            .build()
        private var aspect = 16f / 9
        private var sourceId = ""
        private var language = ""
        var prepared: Clip? = null
        private var released = false

        init {
            // Keep the hidden surface attached and drawn behind the current frame. An invisible
            // TextureView may never create its SurfaceTexture, leaving video decoding cold.
            addView(surface, 0, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
            // React Native owns the parent layout; a slot may be created after the last layout pass.
            if (width > 0 && height > 0) surface.layout(0, 0, width, height)
            player.setVideoTextureView(surface)
            player.setAudioAttributes(AudioAttributes.DEFAULT, true)
            player.setHandleAudioBecomingNoisy(true)
            player.addListener(this)
        }

        fun cue(clip: Clip) {
            player.pause()
            prepared = clip
            if (sourceId != videoId || language != clip.lang || player.playerError != null) {
                sourceId = videoId
                language = clip.lang
                val audio = File(react.filesDir, "$videoId/$language.m4a")
                val video = FilteringMediaSource(
                    factory.createMediaSource(MediaItem.fromUri(uri)), C.TRACK_TYPE_VIDEO
                )
                val track = factory.createMediaSource(MediaItem.fromUri(Uri.fromFile(audio)))
                player.setMediaSource(MergingMediaSource(video, track), clip.start)
                player.prepare()
            } else {
                player.seekTo(clip.start)
            }
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            if (isPlaying && this === current) schedulePreload()
        }

        override fun onPlayerError(error: PlaybackException) {
            if (released || closed) return
            if (this === standby) {
                // Some phones allow only one hardware decoder. Keep the main player usable.
                disablePreload()
            } else if (standby != null && error.errorCode in listOf(
                    PlaybackException.ERROR_CODE_DECODER_INIT_FAILED,
                    PlaybackException.ERROR_CODE_DECODING_FAILED,
                    PlaybackException.ERROR_CODE_DECODING_RESOURCES_RECLAIMED
                )) {
                disablePreload()
                player.prepare()
                player.playWhenReady = wanted
            } else {
                wanted = false
                keepScreenOn = false
                event("error", error.errorCodeName)
            }
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            if (closed || released || this !== current) return
            if (!playWhenReady && wanted && reason != Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) {
                wanted = false
                keepScreenOn = false
                event("pause")
            }
        }

        override fun onVideoSizeChanged(size: VideoSize) {
            if (size.height > 0) aspect = size.width * size.pixelWidthHeightRatio / size.height
            fit()
        }

        fun fit() {
            if (width <= 0 || height <= 0 || aspect <= 0) return
            val factor = aspect * height / width
            surface.setTransform(Matrix().apply {
                setScale(minOf(factor, 1f), minOf(1f / factor, 1f), width / 2f, height / 2f)
            })
        }

        fun release() {
            released = true
            player.removeListener(this)
            player.release()
            removeView(surface)
        }
    }

    private var current = Slot()
    private var standby: Slot? = null
    private val preload = Runnable {
        val clip = next ?: return@Runnable
        if (closed || !wanted || !preloadEnabled || !current.player.isPlaying) return@Runnable
        val slot = standby ?: Slot().also { standby = it }
        if (slot.prepared != clip) slot.cue(clip)
        slot.player.setPlaybackSpeed(speed)
    }

    init {
        react.addLifecycleEventListener(this)
    }

    private fun schedulePreload() {
        removeCallbacks(preload)
        if (wanted && next != null && preloadEnabled && current.player.isPlaying) post(preload)
    }

    private fun clearStandby() {
        removeCallbacks(preload)
        standby?.release()
        standby = null
    }

    private fun disablePreload() {
        preloadEnabled = false
        clearStandby()
    }

    private fun activate(clip: Clip) {
        target = clip
        val ready = standby
        if (ready != null && ready.prepared == clip) {
            current.player.pause()
            current.prepared = null
            standby = current
            current = ready
            bringChildToFront(current.surface)
        } else {
            current.cue(clip)
        }
    }

    // Switch on the Android playback clock. React acknowledges the new serial and supplies
    // the following cue, without a second seek or a round trip before the sound starts.
    private val advance = Runnable {
        inGap = false
        val clip = next ?: return@Runnable
        if (closed || !wanted) return@Runnable
        next = null
        event("advance")
        serial++
        activate(clip)
        current.player.setPlaybackSpeed(speed)
        current.player.play()
        post(this)
    }

    private fun cancelAdvance() {
        removeCallbacks(advance)
        inGap = false
    }

    fun applyCommand(cmd: JSONObject) {
        if (closed) return
        val id = cmd.getString("id")
        val sequence = cmd.getInt("serial")
        val clip = Clip(cmd)
        // Ignore an intermediate React render of the just-finished cue.
        if (videoId == id && sequence < serial) return
        if (videoId != id) {
            clearStandby()
            videoId = id
            uri = Uri.parse(cmd.getString("uri"))
            target = null
        }
        wanted = cmd.getBoolean("playing")
        speed = cmd.optDouble("speed", 1.0).toFloat()
        pauseMs = cmd.optLong("pauseMs", 0).coerceIn(0, 2000)
        next = cmd.optJSONObject("next")?.let { Clip(it) }
        if (inGap && wanted && sequence == serial && clip == target && next != null) return
        cancelAdvance()
        if (sequence != serial || clip != target) {
            serial = sequence
            activate(clip)
        }
        if (next == null) clearStandby()
        current.player.setPlaybackSpeed(speed)
        current.player.playWhenReady = wanted
        keepScreenOn = wanted
        schedulePreload()
        removeCallbacks(this)
        post(this)
    }

    private fun event(kind: String, message: String? = null) {
        if (closed || !react.hasActiveReactInstance()) return
        val data = Arguments.createMap().apply {
            putString("kind", kind)
            putInt("serial", serial)
            putString("id", videoId)
            putDouble("position", current.player.currentPosition.toDouble())
            putString("message", message)
        }
        react.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("studyPlayback", data)
    }

    override fun run() {
        if (closed) return
        val player = current.player
        val end = target?.end ?: -1
        val remaining = end - player.currentPosition
        if (wanted && ((end >= 0 && remaining <= 0) || player.playbackState == Player.STATE_ENDED)) {
            player.pause()
            if (next != null) {
                if (pauseMs == 0L) advance.run() else {
                    inGap = true
                    event("time")
                    postDelayed(advance, pauseMs)
                }
            } else {
                wanted = false
                keepScreenOn = false
                event("end")
            }
        } else {
            event("time")
            if (wanted) postDelayed(this, if (end < 0) 140 else (remaining / speed).toLong().coerceIn(8, 120))
        }
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        for (i in 0 until childCount) getChildAt(i).layout(0, 0, width, height)
        current.fit()
        standby?.fit()
    }

    override fun onHostResume() {}
    override fun onHostPause() {
        if (closed) return
        cancelAdvance()
        clearStandby()
        if (wanted) {
            wanted = false
            keepScreenOn = false
            current.player.pause()
            event("pause")
        }
    }

    override fun onHostDestroy() = dispose()
    fun dispose() {
        if (closed) return
        closed = true
        cancelAdvance()
        keepScreenOn = false
        removeCallbacks(this)
        react.removeLifecycleEventListener(this)
        clearStandby()
        current.release()
    }
}

