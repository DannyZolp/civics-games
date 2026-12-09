import type { ReactNode } from "react";
import { UnstyledButton } from "@mantine/core";
import {
  IconChevronDown,
  IconChevronRight,
  IconFolder,
  IconFolderOpen,
} from "@tabler/icons-react";
import classes from "./FolderList.module.css";

type Props = {
  open: boolean;
  listId: string;
  onClick: () => void;
  children: ReactNode;
};

export function FolderButton({ open, listId, onClick, children }: Props) {
  const Chevron = open ? IconChevronDown : IconChevronRight;
  const Folder = open ? IconFolderOpen : IconFolder;
  return (
    <UnstyledButton
      className={classes.fileLink}
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      onClick={onClick}
    >
      <Chevron size={14} aria-hidden="true" />
      <Folder size={20} className={classes.folderIcon} aria-hidden="true" />
      <span>{children}</span>
    </UnstyledButton>
  );
}
