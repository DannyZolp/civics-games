import type { ImportQuestionProps } from "@/types/import-question";
import { Button, FileButton, SimpleGrid, Stack } from "@mantine/core";
import { IconCloudUpload, IconFileText } from "@tabler/icons-react";
import classes from "./ImportQuestion.module.css";

export function ImportQuestion({
  onTextInput,
  onFileSelected,
}: ImportQuestionProps) {
  return (
    <SimpleGrid cols={{ base: 1, xs: 2 }}>
      <Button
        variant="light"
        size="lg"
        classNames={{ root: classes.choice, label: classes.choiceLabel }}
        onClick={onTextInput}
      >
        <Stack component="span" align="center" gap="sm">
          <IconFileText size={40} />
          <span>Input Question Text</span>
        </Stack>
      </Button>
      <FileButton
        accept=".csv,text/csv"
        onChange={(file) => {
          if (file) onFileSelected(file);
        }}
      >
        {(props) => (
          <Button
            {...props}
            variant="light"
            size="lg"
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
