import "@testing-library/dom";
import { vi, beforeEach } from "vitest";

// Polyfill window.scrollTo
if (typeof window !== "undefined") {
  window.scrollTo = vi.fn();
}

// Polyfill Notification API
if (typeof window !== "undefined" && !("Notification" in window)) {
  Object.defineProperty(window, "Notification", {
    writable: true,
    configurable: true,
    value: class MockNotification {
      static permission: NotificationPermission = "default";
      static requestPermission = vi.fn().mockResolvedValue("granted");
      constructor(public title: string, public options?: NotificationOptions) {}
    },
  });
}

// Polyfill navigator.clipboard
if (typeof navigator !== "undefined" && !navigator.clipboard) {
  Object.defineProperty(navigator, "clipboard", {
    writable: true,
    configurable: true,
    value: {
      writeText: vi.fn().mockResolvedValue(undefined),
    },
  });
}

// Clear localStorage before each test
beforeEach(() => {
  if (typeof window !== "undefined" && window.localStorage) {
    window.localStorage.clear();
  }
});
