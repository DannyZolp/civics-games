import { useContext, useState } from "react";
import { Avatar, Menu, Text, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconChevronRight, IconLogout } from "@tabler/icons-react";
import { UserContext } from "@/auth/UserContext";
import { signOutLocally } from "@/api/auth/session";
import classes from "./NavbarSimple.module.css";

function firstText(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
}

export function ProfileMenu() {
  const user = useContext(UserContext);
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const metadata = user.user_metadata;
  const name = firstText(metadata?.full_name, metadata?.display_name, metadata?.name);
  const contact = firstText(user.email, user.phone);
  const label = name ?? contact ?? "Signed-in user";
  const avatar = firstText(metadata?.avatar_url, metadata?.picture);

  async function signOut() {
    if (busy) return;
    setBusy(true);
    try {
      const { error } = await signOutLocally();
      if (error) throw error;
    } catch {
      notifications.show({
        color: "red",
        title: "Sign-out failed",
        message: "Please try signing out again.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={classes.footer}>
      <Menu position="top" width="target">
        <Menu.Target>
          <UnstyledButton
            className={`${classes.link} ${classes.profile}`}
            aria-label={`Account menu for ${label}`}
          >
            <Avatar src={avatar} name={name} radius="xl" size={40} aria-hidden="true" />
            <span className={classes.identity}>
              <Text component="span" size="sm" fw={500} truncate="end" display="block">
                {label}
              </Text>
              {contact && contact !== label && (
                <Text
                  component="span"
                  size="xs"
                  c="dimmed"
                  truncate="end"
                  display="block"
                >
                  {contact}
                </Text>
              )}
            </span>
            <IconChevronRight size={16} stroke={1.5} aria-hidden="true" />
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item
            leftSection={<IconLogout size={16} aria-hidden="true" />}
            onClick={signOut}
            disabled={busy}
          >
            Sign out
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </div>
  );
}
