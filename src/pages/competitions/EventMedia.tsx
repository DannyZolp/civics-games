import { useCallback, useState } from "react";
import {
  ActionIcon,
  Alert,
  Button,
  Group,
  Modal,
  Paper,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconMovie, IconPlayerPlay, IconRefresh, IconTrash } from "@tabler/icons-react";
import {
  deleteEventMedia,
  listEventMedia,
  type EventClip,
} from "@/api/competitions/media";
import { QueryStatus } from "@/components/QueryStatus";
import { useQuery } from "@/hooks/useQuery";
import { RecordingPlayer } from "./RecordingPlayer";
import { MatchRecordingLinks } from "./MatchRecordingLinks";
import { RecordingRounds } from "./RecordingRounds";

type MediaProps = { eventId: string; refreshEvent: () => Promise<void> };

function MediaList({ eventId, refreshEvent }: MediaProps) {
  const [toDelete, setToDelete] = useState<EventClip>();
  const query = useQuery(
    useCallback((signal: AbortSignal) => listEventMedia(eventId, signal), [eventId]),
  );
  const [selected, setSelected] = useState<string>();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  async function remove() {
    if (!toDelete || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteEventMedia(eventId, toDelete.id);
      if (selected === toDelete.id) setSelected(undefined);
      setToDelete(undefined);
      await Promise.all([query.refresh(), refreshEvent()]);
    } catch (error) {
      setDeleteError(
        error instanceof Error ? error.message : "Could not delete the recording.",
      );
    } finally {
      setDeleting(false);
    }
  }
  if (!query.data) return <QueryStatus {...query} />;
  const { clips, unavailable } = query.data;
  return (
    <Stack gap="sm">
      <Group justify="space-between">
        <Text size="sm">
          {clips.length} {clips.length === 1 ? "recording" : "recordings"}
        </Text>
        <ActionIcon variant="subtle" aria-label="Refresh media" onClick={query.refresh}>
          <IconRefresh size={18} />
        </ActionIcon>
      </Group>
      {unavailable > 0 && (
        <Alert color="yellow">
          Some recording details could not be loaded. Refresh to try again.
        </Alert>
      )}
      {!clips.length && !unavailable && (
        <Text c="dimmed">No videos have been uploaded for this event.</Text>
      )}
      {clips.map((clip) => {
        const minutes = Math.floor((clip.duration ?? 0) / 60);
        const seconds = String(Math.floor((clip.duration ?? 0) % 60)).padStart(2, "0");
        return (
          <Paper key={clip.id} withBorder p="sm">
            <Stack gap="xs">
              <Group>
                <IconMovie size={20} aria-hidden="true" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Text fw={600} style={{ overflowWrap: "anywhere" }}>
                    {clip.name || `Part ${clip.part}`}
                  </Text>
                  <Text size="sm" c="dimmed">
                    {[
                      clip.name && `Part ${clip.part}`,
                      clip.duration && clip.duration > 0 ? `${minutes}:${seconds}` : null,
                      clip.status === "processing" && "Processing",
                      clip.status === "failed" && "Processing failed",
                      clip.status === "pending" && "Upload incomplete",
                      clip.status === "unavailable" && "Recording unavailable",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </div>
                {clip.status === "ready" && (
                  <Button
                    variant="light"
                    size="compact-sm"
                    aria-label={`Play part ${clip.part}`}
                    leftSection={<IconPlayerPlay size={14} />}
                    onClick={() => setSelected(clip.id)}
                  >
                    Play
                  </Button>
                )}
                <ActionIcon
                  variant="subtle"
                  color="red"
                  aria-label={`Delete recording part ${clip.part}`}
                  title="Delete recording"
                  disabled={deleting}
                  onClick={() => {
                    setDeleteError("");
                    setToDelete(clip);
                  }}
                >
                  <IconTrash size={16} aria-hidden="true" />
                </ActionIcon>
              </Group>
              <RecordingRounds
                clip={clip}
                refresh={async () => {
                  await Promise.all([query.refresh(), refreshEvent()]);
                }}
              />
              {clip.status === "ready" && clip.id === selected && (
                <RecordingPlayer eventId={eventId} clip={clip} />
              )}
            </Stack>
          </Paper>
        );
      })}
      <Modal
        opened={!!toDelete}
        onClose={() => {
          if (!deleting) setToDelete(undefined);
        }}
        title="Delete recording"
        centered
        closeOnEscape={!deleting}
        closeOnClickOutside={!deleting}
        withCloseButton={!deleting}
      >
        {toDelete && (
          <Stack>
            <Text>
              Permanently delete{" "}
              <strong>
                {toDelete.name
                  ? `${toDelete.name} (part ${toDelete.part})`
                  : `part ${toDelete.part}`}
              </strong>
              , including its stored media and transcript?
            </Text>
            {deleteError && (
              <Alert role="alert" color="red">
                {deleteError}
              </Alert>
            )}
            <Group justify="flex-end">
              <Button
                data-autofocus
                variant="default"
                disabled={deleting}
                onClick={() => setToDelete(undefined)}
              >
                Cancel
              </Button>
              <Button color="red" loading={deleting} onClick={remove}>
                Delete recording
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}

export function EventMedia(props: MediaProps) {
  return (
    <Stack maw={800} component="section" aria-labelledby="media-heading">
      <Title order={2} size="h3" id="media-heading">
        Media
      </Title>
      <MediaList {...props} />
      <MatchRecordingLinks {...props} />
    </Stack>
  );
}
