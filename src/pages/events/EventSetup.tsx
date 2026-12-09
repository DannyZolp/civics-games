import { useState } from "react";
import {
  ActionIcon,
  Button,
  Group,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import { updateHostedEvent } from "@/api/events/events";
import { addRoom, removeRoom } from "@/api/events/rooms";
import type { HostedEvent, UpdateEvent } from "@/types/events";
import { EventDetailsForm } from "./EventDetailsForm";

type Props = {
  event: HostedEvent;
  update: UpdateEvent;
  busy: boolean;
};

export function EventSetup({ event, update, busy }: Props) {
  const [roomName, setRoomName] = useState("");
  const room = roomName.trim();
  const duplicateRoom = event.rooms.some(
    (name) => name.toLowerCase() === room.toLowerCase(),
  );

  return (
    <Stack>
      <Paper component="section" withBorder radius="md" p="lg">
        <Stack>
          <Title order={2} size="h3">
            Event details
          </Title>
          <EventDetailsForm
            event={event}
            busy={busy}
            onSave={(previous, details) =>
              update(() => updateHostedEvent(event.id, previous, details))
            }
          />
        </Stack>
      </Paper>
      <Paper component="section" withBorder radius="md" p="lg">
        <Stack>
          <Title order={2} size="h3">
            Rooms
          </Title>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!room || duplicateRoom) return;
              if (await update(() => addRoom(event.id, room))) setRoomName("");
            }}
          >
            <Group align="flex-start" gap="xs" wrap="nowrap">
              <TextInput
                flex={1}
                aria-label="Room name"
                placeholder="Room name"
                value={roomName}
                onChange={(e) => setRoomName(e.currentTarget.value)}
                error={duplicateRoom && "This room already exists."}
              />
              <Button variant="default" type="submit" disabled={!room || duplicateRoom}>
                Add room
              </Button>
            </Group>
          </form>
          {event.rooms.map((name) => (
            <Group key={name} justify="space-between">
              <Text size="sm">{name}</Text>
              {!event.matches.some((m) => m.room === name) && (
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  aria-label={`Remove room ${name}`}
                  onClick={() => void update(() => removeRoom(event.id, name))}
                >
                  <IconX size={15} />
                </ActionIcon>
              )}
            </Group>
          ))}
        </Stack>
      </Paper>
    </Stack>
  );
}
