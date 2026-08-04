import { create } from "zustand";

interface TimelineState {
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  playbackRequestId: number;
  togglePlaybackRequestId: number;
  playbackStartTime: number | null;
  playbackEndTime: number | null;
  zoom: number;
  setCurrentTime: (currentTime: number) => void;
  seekTo: (currentTime: number) => void;
  setDuration: (duration: number) => void;
  setIsPlaying: (isPlaying: boolean) => void;
  setZoom: (zoom: number) => void;
  requestPlayback: (startTime: number, endTime: number) => void;
  requestTogglePlayback: () => void;
  clearPlaybackRange: () => void;
}

export const useTimelineStore = create<TimelineState>((set, get) => ({
  currentTime: 0,
  duration: 0,
  isPlaying: false,
  playbackRequestId: 0,
  togglePlaybackRequestId: 0,
  playbackStartTime: null,
  playbackEndTime: null,
  zoom: 1,

  setCurrentTime(currentTime) {
    set({ currentTime: clamp(currentTime, 0, get().duration) });
  },

  seekTo(currentTime) {
    set({
      currentTime: clamp(currentTime, 0, get().duration),
      playbackStartTime: null,
      playbackEndTime: null
    });
  },

  setDuration(duration) {
    set({
      duration: Math.max(0, duration),
      currentTime: clamp(get().currentTime, 0, duration)
    });
  },

  setIsPlaying(isPlaying) {
    set({ isPlaying });
  },

  setZoom(zoom) {
    set({ zoom: clamp(zoom, 1, 4) });
  },

  requestPlayback(startTime, endTime) {
    set((state) => {
      const nextStartTime = clamp(startTime, 0, state.duration);
      return {
        currentTime: nextStartTime,
        playbackStartTime: nextStartTime,
        playbackEndTime: clamp(Math.max(endTime, startTime), 0, state.duration),
        playbackRequestId: state.playbackRequestId + 1
      };
    });
  },

  requestTogglePlayback() {
    set((state) => ({ togglePlaybackRequestId: state.togglePlaybackRequestId + 1 }));
  },

  clearPlaybackRange() {
    set({ playbackStartTime: null, playbackEndTime: null });
  }
}));

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}
