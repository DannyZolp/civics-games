import { useCallback, useEffect, useRef, useState } from "react";
import { notifications } from "@mantine/notifications";

type Read<T> = (signal: AbortSignal) => Promise<T>;

// Each mounted consumer owns its request. Changes arriving during a read
// schedule one more read so a slower response cannot restore stale data.
export function useQuery<T>(read: Read<T>) {
  const [state, setState] = useState<{ read: Read<T>; data?: T; error?: string }>();
  const current = useRef<() => Promise<void>>(async () => {});
  const refresh = useCallback(() => current.current(), []);
  useEffect(() => {
    const controller = new AbortController();
    let inFlight: Promise<void> | undefined;
    let pending = false;
    let loaded = false;
    function reload(): Promise<void> {
      pending = true;
      if (inFlight) return inFlight;
      inFlight = (async () => {
        while (pending && !controller.signal.aborted) {
          pending = false;
          try {
            const data = await read(controller.signal);
            if (controller.signal.aborted) return;
            loaded = true;
            setState({ read, data });
          } catch (err) {
            if (controller.signal.aborted) return;
            const error = err instanceof Error ? err.message : "Please try again.";
            if (loaded)
              notifications.show({
                color: "red",
                title: "Unable to refresh",
                message: error,
              });
            else setState({ read, error });
          }
        }
      })().finally(() => {
        inFlight = undefined;
      });
      return inFlight;
    }
    current.current = reload;
    void reload();
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.abort();
      current.current = async () => {};
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [read]);
  return {
    data: state?.read === read ? state.data : undefined,
    error: state?.read === read ? state.error : undefined,
    refresh,
  };
}
