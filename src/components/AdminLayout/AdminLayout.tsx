import type { AdminLayoutProps } from "@/types/layout";
import { AppShell, Burger, Group, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { NavbarSimple } from "@/components/NavbarSimple/NavbarSimple";
import { AccountActions } from "@/auth/AdminAuth";

export function AdminLayout({ children }: AdminLayoutProps) {
  const [opened, { toggle, close }] = useDisclosure();

  return (
    <AppShell
      header={{ height: 60 }}
      navbar={{ width: 300, breakpoint: "sm", collapsed: { mobile: !opened } }}
      padding="md"
    >
      <AppShell.Header>
        <Group h="100%" px={{ base: "xs", sm: "md" }} gap="xs" wrap="nowrap">
          <Burger
            opened={opened}
            onClick={toggle}
            hiddenFrom="sm"
            size="sm"
            aria-label={opened ? "Close navigation" : "Open navigation"}
            aria-expanded={opened}
            aria-controls="admin-navbar"
          />
          <Group gap="xs" wrap="nowrap" flex={1} miw={0}>
            <img
              src="/logo.png"
              alt=""
              width={44}
              height={44}
              style={{ objectFit: "contain", flexShrink: 0 }}
            />
            <Text fw={600} lh={1.2}>
              Wisconsin Civics Games
            </Text>
          </Group>
          <Group style={{ flexShrink: 0 }}>
            <AccountActions />
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar id="admin-navbar">
        <NavbarSimple onNavigate={close} />
      </AppShell.Navbar>

      <AppShell.Main>{children}</AppShell.Main>
    </AppShell>
  );
}
