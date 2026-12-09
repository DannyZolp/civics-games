import { Alert, Button, Loader } from "@mantine/core";

export function QueryStatus({
  error,
  refresh,
}: {
  error?: string;
  refresh: () => Promise<void>;
}) {
  if (!error) return <Loader aria-label="Loading data" />;
  return (
    <Alert role="alert" color="red" title="Unable to load data">
      {error}{" "}
      <Button variant="subtle" onClick={refresh}>
        Retry
      </Button>
    </Alert>
  );
}
