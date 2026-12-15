import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../features/auth/auth-context";
import { fetchMyAssignedScannerEvents } from "../features/checkin/checkin.api";
import { NotificationBell } from "../features/notifications/NotificationBell";
import afterhours from "../styles/Afterhours.module.css";
import styles from "./Layout.module.css";

function navLinkClass({ isActive }: { isActive: boolean }): string {
  return isActive
    ? `${styles.navLink} ${styles.navLinkActive}`
    : styles.navLink;
}

function mobileNavLinkClass({ isActive }: { isActive: boolean }): string {
  return isActive
    ? `${styles.mobileNavLink} ${styles.mobileNavLinkActive}`
    : styles.mobileNavLink;
}

interface LayoutProps {
  children: ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isHome = pathname === "/";
  const isPublicSurface =
    isHome ||
    pathname === "/events" ||
    /^\/events\/[^/]+$/.test(pathname) ||
    /^\/o\/[^/]+$/.test(pathname);
  const isCustomerOrderSurface = /^\/orders(?:\/[^/]+)?\/?$/.test(pathname);
  const isCustomerTicketSurface = /^\/tickets(?:\/[^/]+)?\/?$/.test(pathname);
  const isCheckoutSurface =
    /^\/events\/[^/]+\/checkout\/?$/.test(pathname) || pathname === "/mock-pay";
  const isOrganizationSurface = /^\/organizations(?:\/[^/]+)?\/?$/.test(pathname);
  const isOrganizerEventSurface = /^\/organizations\/[^/]+\/events(?:\/[^/]+)?\/?$/.test(pathname);
  const isScannerSurface = /^\/scanner(?:\/[^/]+)?\/?$/.test(pathname) || /^\/organizations\/[^/]+\/events\/[^/]+\/scanners\/?$/.test(pathname);
  const isSuperAdminSurface = /^\/admin\/organizations\/?$/.test(pathname);
  const isSupportSurface = /^\/support(?:\/[^/]+)?\/?$/.test(pathname) || /^\/organizations\/[^/]+\/support(?:\/[^/]+)?\/?$/.test(pathname);
  const isNotificationsSurface = pathname === "/notifications";
  const isAccountSurface = pathname === "/account";
  const usesAfterhoursChrome =
    isPublicSurface || isCustomerOrderSurface || isCustomerTicketSurface || isCheckoutSurface || isOrganizationSurface || isOrganizerEventSurface || isScannerSurface || isSuperAdminSurface || isSupportSurface || isNotificationsSurface || isAccountSurface;
  const { status, user, logout, isLoggingOut } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);

  const scannerAccessQuery = useQuery({
    queryKey: ["scanner", "has-access", user?.id],
    queryFn: () => fetchMyAssignedScannerEvents({ page: 1, limit: 1 }),
    enabled: status === "authenticated" && Boolean(user?.id),
    staleTime: 60_000,
    retry: false,
  });

  const hasScannerAccess =
    status === "authenticated" &&
    ((scannerAccessQuery.data?.meta.total ?? 0) > 0 ||
      (scannerAccessQuery.data?.items.length ?? 0) > 0);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const previousOverflow = document.body.style.overflow;
    if (usesAfterhoursChrome) {
      drawerRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
      document.body.style.overflow = "hidden";
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        menuButtonRef.current?.focus();
      }
      if (usesAfterhoursChrome && event.key === "Tab") {
        const controls = drawerRef.current?.querySelectorAll<HTMLElement>(
          "a[href], button:not(:disabled)",
        );
        const first = controls?.[0];
        const last = controls?.[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (usesAfterhoursChrome) document.body.style.overflow = previousOverflow;
    };
  }, [mobileMenuOpen, usesAfterhoursChrome]);

  function closeMobileMenu() {
    setMobileMenuOpen(false);
  }

  async function handleLogout() {
    closeMobileMenu();
    await logout();
    navigate("/login", { replace: true, state: null });
  }

  return (
    <div
      className={`${styles.shell} ${usesAfterhoursChrome ? `${afterhours.theme} ${styles.publicChrome}` : ""} ${isHome ? styles.homeShell : ""} ${isOrganizationSurface || isOrganizerEventSurface || isScannerSurface || isSuperAdminSurface || isSupportSurface || isNotificationsSurface || isAccountSurface ? styles.organizationChrome : ""}`}
    >
      {usesAfterhoursChrome ? (
        <a href="#main-content" className={styles.skipLink}>
          Skip to main content
        </a>
      ) : null}
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <div className={styles.brandGroup}>
            <Link to="/" className={styles.brand} onClick={closeMobileMenu}>
              {usesAfterhoursChrome ? (
                <span className={styles.brandMark} aria-hidden="true">
                  ✳
                </span>
              ) : null}
              Eventora
            </Link>
            <nav aria-label="Primary navigation" className={styles.nav}>
              <NavLink to="/" end className={navLinkClass}>
                Home
              </NavLink>
              <NavLink to="/events" className={navLinkClass}>
                Events
              </NavLink>
              {status === "authenticated" ? (
                <>
                  <NavLink to="/account" className={navLinkClass}>
                    Account
                  </NavLink>
                  <NavLink to="/orders" className={navLinkClass}>
                    My Orders
                  </NavLink>
                  <NavLink to="/tickets" className={navLinkClass}>
                    My Tickets
                  </NavLink>
                  {hasScannerAccess ? (
                    <NavLink to="/scanner" className={navLinkClass}>
                      Scanner
                    </NavLink>
                  ) : null}
                  <NavLink to="/support" className={navLinkClass}>
                    Support
                  </NavLink>
                  <NavLink to="/organizations" className={navLinkClass}>
                    Organizations
                  </NavLink>
                  {user?.isSuperAdmin ? (
                    <NavLink to="/admin/organizations" className={navLinkClass}>
                      Super Admin
                    </NavLink>
                  ) : null}
                </>
              ) : null}
            </nav>
          </div>

          <div className={styles.headerRight}>
            <div className={styles.desktopAuth}>
              {isPublicSurface && status !== "loading" ? (
                <Link
                  to={
                    status === "authenticated"
                      ? "/organizations/new"
                      : "/register"
                  }
                  className={styles.createOrgLink}
                >
                  Create organization <span aria-hidden="true">↗</span>
                </Link>
              ) : null}
              {status === "loading" ? (
                <span className={styles.sessionBadge}>Loading…</span>
              ) : status === "authenticated" && user ? (
                <>
                  <NotificationBell />
                  <Link to="/account" className={styles.userPill}>
                    <span className={styles.userName}>{user.name}</span>
                    {user.isSuperAdmin ? (
                      <span className={styles.roleTag}>Super Admin</span>
                    ) : null}
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    disabled={isLoggingOut}
                    className={styles.ghostButton}
                  >
                    {isLoggingOut ? "Signing out…" : "Sign out"}
                  </button>
                </>
              ) : (
                <>
                  <Link to="/login" className={styles.ghostButton}>
                    {isPublicSurface ? "Log in" : "Sign in"}
                  </Link>
                  <Link to="/register" className={styles.primaryLink}>
                    {isPublicSurface ? "Sign up" : "Create account"}
                  </Link>
                </>
              )}
            </div>

            <div className={styles.mobileControls}>
              {status === "authenticated" && user ? <NotificationBell /> : null}
              <button
                ref={menuButtonRef}
                type="button"
                aria-expanded={mobileMenuOpen}
                aria-controls="mobile-nav-drawer"
                aria-label={
                  mobileMenuOpen
                    ? "Close navigation menu"
                    : "Open navigation menu"
                }
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                className={styles.menuButton}
              >
                <span className={styles.menuIcon} aria-hidden="true">
                  {mobileMenuOpen ? "✕" : "☰"}
                </span>
                <span>Menu</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {mobileMenuOpen ? (
        <div
          className={styles.drawerBackdrop}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              closeMobileMenu();
            }
          }}
        >
          <aside
            ref={drawerRef}
            id="mobile-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            className={styles.drawer}
          >
            <div className={styles.drawerHeader}>
              <span className={styles.brand}>Eventora</span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => {
                  closeMobileMenu();
                  menuButtonRef.current?.focus();
                }}
                className={styles.ghostButton}
              >
                Close
              </button>
            </div>

            {status === "authenticated" && user ? (
              <div className={styles.drawerUserBox}>
                <strong>{user.name}</strong>
                <span className={styles.drawerUserEmail}>{user.email}</span>
                {user.isSuperAdmin ? (
                  <span className={styles.roleTag}>Super Admin</span>
                ) : null}
              </div>
            ) : null}

            <nav
              aria-label="Mobile menu links"
              className={styles.mobileNavList}
            >
              <NavLink
                to="/"
                end
                className={mobileNavLinkClass}
                onClick={closeMobileMenu}
              >
                Home
              </NavLink>
              <NavLink
                to="/events"
                className={mobileNavLinkClass}
                onClick={closeMobileMenu}
              >
                Events
              </NavLink>
              {status === "authenticated" ? (
                <>
                  <NavLink
                    to="/account"
                    className={mobileNavLinkClass}
                    onClick={closeMobileMenu}
                  >
                    Account
                  </NavLink>
                  <NavLink
                    to="/orders"
                    className={mobileNavLinkClass}
                    onClick={closeMobileMenu}
                  >
                    My Orders
                  </NavLink>
                  <NavLink
                    to="/tickets"
                    className={mobileNavLinkClass}
                    onClick={closeMobileMenu}
                  >
                    My Tickets
                  </NavLink>
                  {hasScannerAccess ? (
                    <NavLink
                      to="/scanner"
                      className={mobileNavLinkClass}
                      onClick={closeMobileMenu}
                    >
                      Scanner
                    </NavLink>
                  ) : null}
                  <NavLink
                    to="/support"
                    className={mobileNavLinkClass}
                    onClick={closeMobileMenu}
                  >
                    Support
                  </NavLink>
                  <NavLink
                    to="/organizations"
                    className={mobileNavLinkClass}
                    onClick={closeMobileMenu}
                  >
                    Organizations
                  </NavLink>
                  {user?.isSuperAdmin ? (
                    <NavLink
                      to="/admin/organizations"
                      className={mobileNavLinkClass}
                      onClick={closeMobileMenu}
                    >
                      Super Admin
                    </NavLink>
                  ) : null}
                </>
              ) : null}
            </nav>

            <div className={styles.drawerFooterActions}>
              {isPublicSurface && status !== "loading" ? (
                <Link
                  to={
                    status === "authenticated"
                      ? "/organizations/new"
                      : "/register"
                  }
                  onClick={closeMobileMenu}
                  className={styles.createOrgLink}
                >
                  Create organization <span aria-hidden="true">↗</span>
                </Link>
              ) : null}
              {status === "authenticated" ? (
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  disabled={isLoggingOut}
                  className={styles.ghostButton}
                >
                  {isLoggingOut ? "Signing out…" : "Sign out"}
                </button>
              ) : (
                <>
                  <Link
                    to="/login"
                    className={styles.ghostButton}
                    onClick={closeMobileMenu}
                  >
                    {isPublicSurface ? "Log in" : "Sign in"}
                  </Link>
                  <Link
                    to="/register"
                    className={styles.primaryLink}
                    onClick={closeMobileMenu}
                  >
                    {isPublicSurface ? "Sign up" : "Create account"}
                  </Link>
                </>
              )}
            </div>
          </aside>
        </div>
      ) : null}

      <main
        id="main-content"
        tabIndex={usesAfterhoursChrome ? -1 : undefined}
        className={`${styles.main} ${isHome ? styles.homeMain : ""}`}
      >
        {children}
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <div className={styles.footerBrand}>
            <Link to="/" className={styles.brand}>
              {usesAfterhoursChrome ? (
                <span className={styles.brandMark} aria-hidden="true">
                  ✳
                </span>
              ) : null}
              Eventora
            </Link>
            <p className={styles.footerTagline}>
              {isPublicSurface
                ? "Campus & community. Find your next plan, keep your tickets close, and show up."
                : "Curated campus and community events with server-verified payments and single-use QR entry credentials."}
            </p>
          </div>

          <div className={styles.footerColumns}>
            <div className={styles.footerCol}>
              <span className={styles.footerColTitle}>Discover</span>
              <Link to="/events" className={styles.footerLink}>
                All Upcoming Events
              </Link>
              <Link
                to="/events?category=TECHNOLOGY"
                className={styles.footerLink}
              >
                Technology
              </Link>
              <Link to="/events?category=SEMINAR" className={styles.footerLink}>
                Seminars
              </Link>
              <Link to="/events?category=SPORTS" className={styles.footerLink}>
                Sports
              </Link>
              <Link to="/events?category=CONCERT" className={styles.footerLink}>
                Concerts
              </Link>
              <Link
                to="/events?category=COMPETITION"
                className={styles.footerLink}
              >
                Competitions
              </Link>
            </div>

            <div className={styles.footerCol}>
              <span className={styles.footerColTitle}>
                Attendees &amp; Hosts
              </span>
              {isPublicSurface && status !== "loading" ? (
                <Link
                  to={
                    status === "authenticated"
                      ? "/organizations/new"
                      : "/register"
                  }
                  className={styles.footerLink}
                >
                  Create organization
                </Link>
              ) : null}
              {status === "authenticated" ? (
                <>
                  <Link to="/orders" className={styles.footerLink}>
                    My Orders
                  </Link>
                  <Link to="/tickets" className={styles.footerLink}>
                    My Tickets
                  </Link>
                  {hasScannerAccess ? (
                    <Link to="/scanner" className={styles.footerLink}>
                      Gate Scanner
                    </Link>
                  ) : null}
                  <Link to="/organizations" className={styles.footerLink}>
                    Organizations
                  </Link>
                  <Link to="/support" className={styles.footerLink}>
                    Support Chat
                  </Link>
                  {user?.isSuperAdmin ? (
                    <Link
                      to="/admin/organizations"
                      className={styles.footerLink}
                    >
                      Super Admin Console
                    </Link>
                  ) : null}
                </>
              ) : (
                <>
                  <Link to="/login" className={styles.footerLink}>
                    {isPublicSurface ? "Log in" : "Sign in"}
                  </Link>
                  <Link to="/register" className={styles.footerLink}>
                    {isPublicSurface ? "Sign up" : "Create account"}
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>

        <div className={styles.footerBottom}>
          <span>
            © 2026 Eventora · Secure Event Ticketing &amp; Verification
          </span>
        </div>
      </footer>
    </div>
  );
}
