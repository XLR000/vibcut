/// <reference types="vite/client" />

import type { VibCutApi } from "./shared/ipc/types";

declare global {
  interface Window {
    vibcut?: VibCutApi;
  }
}
