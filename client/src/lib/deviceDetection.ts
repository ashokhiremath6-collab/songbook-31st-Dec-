import type { DeviceType } from "@shared/schema";

export function detectDeviceType(): DeviceType {
  if (typeof window === "undefined") {
    return "desktop";
  }

  const ua = navigator.userAgent.toLowerCase();
  const screenWidth = window.innerWidth;
  
  const isIOS = /iphone|ipod/.test(ua);
  const isAndroidPhone = /android/.test(ua) && /mobile/.test(ua);
  const isPhone = isIOS || isAndroidPhone || screenWidth < 768;
  
  if (isPhone) {
    return "phone";
  }
  
  const isIPad = /ipad/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroidTablet = /android/.test(ua) && !/mobile/.test(ua);
  const isTablet = isIPad || isAndroidTablet || (screenWidth >= 768 && screenWidth < 1024 && "ontouchstart" in window);
  
  if (isTablet) {
    return "tablet";
  }
  
  return "desktop";
}

export function getDeviceLabel(deviceType: DeviceType): string {
  switch (deviceType) {
    case "phone":
      return "Phone";
    case "tablet":
      return "Tablet";
    case "desktop":
      return "Desktop";
  }
}
