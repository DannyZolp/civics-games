import type { NavbarSimpleProps } from "@/types/layout";
import {
  IconListNumbers,
  IconLayoutDashboard,
  IconCalendarEvent,
  IconQuestionMark,
  IconSchool,
  IconTrophy,
} from "@tabler/icons-react";
import { Link, useLocation } from "wouter";
import classes from "@/components/NavbarSimple/NavbarSimple.module.css";

const links = [
  { href: "/", label: "Dashboard", icon: IconLayoutDashboard },
  { href: "/questions", label: "Question Bank", icon: IconQuestionMark },
  { href: "/competitions", label: "Past Seasons", icon: IconTrophy },
  { href: "/judge-scripts", label: "Judge Scripts", icon: IconListNumbers },
  { href: "/events", label: "Events", icon: IconCalendarEvent },
  { href: "/schools", label: "Schools", icon: IconSchool },
];

export function NavbarSimple({ onNavigate }: NavbarSimpleProps) {
  const [location] = useLocation();

  return (
    <nav className={classes.navbar} aria-label="Admin navigation">
      <div className={classes.navbarMain}>
        {/* <Group className={classes.header} justify="space-between"></Group> */}

        {links.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className={classes.link}
            data-active={
              location === href || location.startsWith(href + "/") || undefined
            }
            aria-current={location === href ? "page" : undefined}
            onClick={onNavigate}
          >
            <Icon className={classes.linkIcon} stroke={1.5} aria-hidden="true" />
            <span>{label}</span>
          </Link>
        ))}
      </div>

      {/* <div className={classes.footer}></div> */}
    </nav>
  );
}
