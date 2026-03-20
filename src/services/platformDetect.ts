export function isNative(): boolean { return !!(window as any).Capacitor?.isNativePlatform?.(); }
export function isAndroid(): boolean { return isNative() && (window as any).Capacitor?.getPlatform?.() === 'android'; }
export function isIOS(): boolean { return isNative() && (window as any).Capacitor?.getPlatform?.() === 'ios'; }
