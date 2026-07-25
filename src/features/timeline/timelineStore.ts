import { create } from "zustand";

interface TimelineState {
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  zoom: number;
  setCurrentTime: (currentTime: number) => void;
  setDuration: (duration: number) => void;
  setIsPlaying: (isPlaying: boolean) => void;
  setZoom: (zoom: number) => void;
}

export const useTimelineStore = create<TimelineState>((set, get) => ({
  currentTime: 0,
  duration: 0,
  isPlaying: false,
  zoom: 1,

  setCurrentTime(currentTime) {
    set({ currentTime: clamp(currentTime, 0, get().duration) });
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
  }
}));

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}
