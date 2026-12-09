import { useRef, useState } from "react";
import { notifications } from "@mantine/notifications";

export function useWrite(refresh?: () => Promise<void>) {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  async function write(change: () => Promise<unknown>) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    try {
      await change();
      await refresh?.();
      return true;
    } catch (error) {
      notifications.show({
        color: "red",
        title: "Unable to save",
        message: error instanceof Error ? error.message : "Please try again.",
      });
      await refresh?.();
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { write, busy };
}
