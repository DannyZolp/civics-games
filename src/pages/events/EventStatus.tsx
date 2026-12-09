import { Badge } from "@mantine/core";
import type { HostMatch } from "@/types/events";

export function EventStatus({ status }: { status: HostMatch["status"] }) {
  return (
    <Badge
      variant="light"
      color={{ Live: "teal", Scheduled: "gray", Finished: "blue" }[status]}
      leftSection={
        status === "Live" && (
          <span
            style={{
              display: "block",
              borderRadius: "50%",
              width: 6,
              height: 6,
              background: "currentColor",
            }}
          />
        )
      }
    >
      {status}
    </Badge>
  );
}
