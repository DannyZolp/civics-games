import type { NavbarSimpleProps } from "@/types/layout";
import {
  IconListNumbers,
  IconLayoutDashboard,
  IconCalendarEvent,
  IconQuestionMark,
  IconSchool,
  IconTag,
  IconTrophy,
} from "@tabler/icons-react";
import { Link, useLocation } from "wouter";
import { ProfileMenu } from "./ProfileMenu";
import classes from "@/components/NavbarSimple/NavbarSimple.module.css";

const links = [
  { href: "/", label: "Dashboard", icon: IconLayoutDashboard },
  {
    href: "/questions",
    label: "Question Bank",
    icon: IconQuestionMark,
    children: [{ href: "/questions/topics", label: "Manage Topics", icon: IconTag }],
  },
  { href: "/competitions", label: "Past Seasons", icon: IconTrophy },
  { href: "/judge-scripts", label: "Judge Scripts", icon: IconListNumbers },
  { href: "/events", label: "Events", icon: IconCalendarEvent },
  { href: "/schools", label: "Schools", icon: IconSchool },
];

export function NavbarSimple({ onNavigate }: NavbarSimpleProps) {
  const [location] = useLocation();
  const section = links.find(
    ({ href }) => location === href || location.startsWith(href + "/"),
  );

  return (
    <nav className={classes.navbar} aria-label="Admin navigation">
      <div className={classes.navbarMain}>
        {links.map(({ href, label, icon: Icon, children }) => (
          <div key={href}>
            <Link
              href={href}
              className={classes.link}
              data-active={
                (section?.href === href &&
                  !children?.some((child) => child.href === location)) ||
                undefined
              }
              aria-current={location === href ? "page" : undefined}
              onClick={onNavigate}
            >
              <Icon className={classes.linkIcon} stroke={1.5} aria-hidden="true" />
              <span>{label}</span>
            </Link>
            {section?.href === href && children && (
              <ul className={classes.subLinks} aria-label={label}>
                {children.map(({ href, label, icon: ChildIcon }) => (
                  <li key={href}>
                    <Link
                      href={href}
                      className={classes.link}
                      data-active={location === href || undefined}
                      aria-current={location === href ? "page" : undefined}
                      onClick={onNavigate}
                    >
                      <ChildIcon
                        className={classes.linkIcon}
                        stroke={1.5}
                        aria-hidden="true"
                      />
                      <span>{label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>

      <ProfileMenu />
    </nav>
  );
}
