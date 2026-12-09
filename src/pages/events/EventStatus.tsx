import { Badge } from "@mantine/core";
import type { HostMatch } from "@/types/events";

export function EventStatus({
  status,
  onDark = false,
}: {
  status: HostMatch["status"];
  onDark?: boolean;
}) {
  const color = { Live: "teal", Scheduled: "gray", Finished: "blue" }[status];
  return (
    <Badge
      variant={onDark ? "outline" : "light"}
      color={onDark ? `${color}.2` : color}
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
