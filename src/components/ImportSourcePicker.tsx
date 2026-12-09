import { useRef } from "react";
import { Button, FileButton, SimpleGrid, Stack } from "@mantine/core";
import { IconCloudUpload, IconFileText } from "@tabler/icons-react";
import classes from "./ImportSourcePicker.module.css";

type Props = {
  textLabel: string;
  accept: string;
  reading?: boolean;
  onTextInput: () => void;
  onFileSelected: (file: File) => void;
};

export function ImportSourcePicker({
  textLabel,
  accept,
  reading,
  onTextInput,
  onFileSelected,
}: Props) {
  const resetPicker = useRef<() => void>(null);
  return (
    <SimpleGrid cols={{ base: 1, xs: 2 }}>
      <Button
        variant="light"
        size="lg"
        classNames={{ root: classes.choice, label: classes.choiceLabel }}
        onClick={onTextInput}
        disabled={reading}
      >
        <Stack component="span" align="center" gap="sm">
          <IconFileText size={40} />
          <span>{textLabel}</span>
        </Stack>
      </Button>
      <FileButton
        accept={accept}
        resetRef={resetPicker}
        disabled={reading}
        onChange={(file) => {
          if (file) onFileSelected(file);
          resetPicker.current?.();
        }}
      >
        {(props) => (
          <Button
            {...props}
            variant="light"
            size="lg"
            loading={reading}
            classNames={{
              root: classes.choice,
              label: classes.choiceLabel,
            }}
          >
            <Stack component="span" align="center" gap="sm">
              <IconCloudUpload size={40} />
              <span>Upload File</span>
            </Stack>
          </Button>
        )}
      </FileButton>
    </SimpleGrid>
  );
}
