import { NavLink } from "react-router-dom";
import AppHeader from "./AppHeader.jsx";
import Footer from "../../components/Footer.jsx";

export default function WorkspaceShell({
  variant,
  title,
  eyebrow,
  navigation,
  titleId,
  sidebarLabel,
  navigationLabel,
  mainLabel,
  children,
}) {
  if (variant !== "admin" && variant !== "account") {
    throw new TypeError("WorkspaceShell requires an admin or account variant.");
  }

  const isAdmin = variant === "admin";
  const heading = (
    <>
      <p className={variant + "-sidebar__eyebrow"}>{eyebrow}</p>
      <h1
        id={titleId}
        className={isAdmin ? undefined : "account-sidebar__title"}
      >
        {title}
      </h1>
    </>
  );

  return (
    <div className={variant + "-shell"}>
      <AppHeader />
      <div className={variant + "-layout"}>
        <aside
          className={variant + "-sidebar"}
          aria-labelledby={isAdmin ? titleId : undefined}
          aria-label={sidebarLabel}
        >
          {isAdmin ? heading : <div>{heading}</div>}
          <nav aria-label={navigationLabel}>
            <ul className={variant + "-navigation"}>
              {navigation.map((item) => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    className={({ isActive }) =>
                      variant + "-navigation__link" + (isActive ? " is-active" : "")
                    }
                  >
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
        <main
          id="main-content"
          tabIndex={-1}
          className={variant + "-content"}
          aria-label={mainLabel}
        >
          {children}
        </main>
      </div>
      <Footer />
    </div>
  );
}
