import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

// Heroicons outline paths, drawn at 24x24.
const ICONS = {
  home: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
  about: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  concerns: 'M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z',
  dashboard: 'M4 5a1 1 0 011-1h4a1 1 0 011 1v7a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM14 5a1 1 0 011-1h4a1 1 0 011 1v3a1 1 0 01-1 1h-4a1 1 0 01-1-1V5zM4 16a1 1 0 011-1h4a1 1 0 011 1v3a1 1 0 01-1 1H5a1 1 0 01-1-1v-3zM14 13a1 1 0 011-1h4a1 1 0 011 1v7a1 1 0 01-1 1h-4a1 1 0 01-1-1v-7z',
  schoolYears: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z',
  logout: 'M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1',
  login: 'M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1',
};

const NavIcon = ({ name, className }) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={ICONS[name]} />
  </svg>
);

// The links each visitor sees, in menu order. Both the desktop bar and the
// mobile menu render from this list; only their styling differs.
const navLinks = (user) => {
  const links = [
    { to: '/', label: 'Home', icon: 'home' },
    { to: '/about', label: 'About', icon: 'about' },
    { to: '/concerns', label: 'Concerns', icon: 'concerns' },
  ];
  if (user) {
    links.push({ to: '/dashboard', label: 'Dashboard', icon: 'dashboard' });
    if (user.role === 'guidance_counselor') {
      links.push({ to: '/school-years', label: 'School Years', icon: 'schoolYears' });
    }
  }
  return links;
};

// Per-menu styling. `action` is the highlighted Login/Logout control.
const STYLES = {
  desktop: {
    item: 'px-3 xl:px-4 py-2 rounded-lg transition-all duration-300 flex items-center gap-2 whitespace-nowrap',
    active: 'bg-white/20 font-semibold shadow-lg backdrop-blur-sm',
    idle: 'hover:bg-white/10',
    icon: 'w-4 h-4',
    logout: 'px-3 xl:px-4 py-2 bg-white/20 hover:bg-white/30 rounded-lg transition-all duration-300 font-semibold shadow-lg backdrop-blur-sm flex items-center gap-2 whitespace-nowrap',
  },
  mobile: {
    item: 'flex items-center gap-3 px-4 py-3 rounded-lg transition-all duration-300',
    active: 'bg-white/20 font-semibold shadow-lg',
    idle: 'hover:bg-white/10',
    icon: 'w-5 h-5',
    logout: 'w-full flex items-center gap-3 px-4 py-3 bg-white/20 hover:bg-white/30 rounded-lg transition-all duration-300 font-semibold shadow-lg',
    // On phones Login is always the highlighted call to action.
    login: 'flex items-center justify-center gap-3 px-4 py-3 bg-white/20 hover:bg-white/30 rounded-lg transition-all duration-300 font-semibold shadow-lg',
  },
};

const NavItems = ({ variant, user, isActive, onNavigate, onLogout }) => {
  const style = STYLES[variant];
  const linkClass = (to) => `${style.item} ${isActive(to) ? style.active : style.idle}`;

  return (
    <>
      {navLinks(user).map(({ to, label, icon }) => (
        <li key={to}>
          <Link to={to} onClick={onNavigate} className={linkClass(to)}>
            <NavIcon name={icon} className={style.icon} />
            <span>{label}</span>
          </Link>
        </li>
      ))}
      <li>
        {user ? (
          <button onClick={onLogout} className={style.logout}>
            <NavIcon name="logout" className={style.icon} />
            <span>Logout</span>
          </button>
        ) : (
          <Link to="/login" onClick={onNavigate} className={style.login || linkClass('/login')}>
            <NavIcon name="login" className={style.icon} />
            <span>Login</span>
          </Link>
        )}
      </li>
    </>
  );
};

const Navbar = () => {
  const location = useLocation();
  const { user, logout } = useAuth();
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const isActive = (path) => location.pathname === path;

  const toggleMenu = () => {
    setIsMenuOpen(!isMenuOpen);
  };

  const closeMenu = () => {
    setIsMenuOpen(false);
  };

  // Any route change closes the menu, including browser back/forward.
  useEffect(() => {
    setIsMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!isMenuOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setIsMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isMenuOpen]);

  return (
    <nav className="sticky top-0 z-40 pt-[env(safe-area-inset-top)] bg-gradient-to-r from-primary-700 via-primary-800 to-primary-700 text-white shadow-lg shadow-primary-900/10">
      {/* Bottom accent line */}
      <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-white to-transparent opacity-20"></div>

      <div className="container mx-auto px-4">
        <div className="flex items-center justify-between py-4">
          {/* Logo and School Name - Left Side */}
          <Link
            to="/"
            className="flex items-center gap-3 hover:opacity-90 transition-all duration-300 group"
            onClick={closeMenu}
          >
            <div className="relative shrink-0">
              <div className="absolute inset-0 bg-white rounded-full blur-md opacity-30 group-hover:opacity-50 transition-opacity"></div>
              <img
                src="/images/cunhs_logo.png"
                alt="School Logo"
                className="relative w-11 h-11 rounded-full border-2 border-white shadow-lg transform group-hover:scale-110 transition-transform duration-300"
              />
            </div>
            <div className="flex min-w-0 flex-col">
              <span className="font-bold text-base xl:text-lg leading-tight">Cupang National High School</span>
              <span className="text-xs text-primary-100 hidden sm:block">Excellence in Education</span>
            </div>
          </Link>

          {/* Right Side - Notification & Hamburger */}
          <div className="flex items-center gap-3">
            {/* Hamburger Button (Mobile Only) */}
            <button
              onClick={toggleMenu}
              className="lg:hidden p-2.5 -mr-2.5 rounded-lg hover:bg-white/10 transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-white/50 backdrop-blur-sm"
              aria-label={isMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={isMenuOpen}
              aria-controls="mobile-menu"
            >
              <svg
                className="w-6 h-6 transition-transform duration-300"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2.5}
                  d={isMenuOpen ? 'M6 18L18 6M6 6l12 12' : 'M4 6h16M4 12h16M4 18h16'}
                />
              </svg>
            </button>
          </div>

          {/* Desktop Menu */}
          <ul className="hidden lg:flex items-center gap-2 xl:gap-3">
            <NavItems variant="desktop" user={user} isActive={isActive} onLogout={logout} />
          </ul>
        </div>

        {/* Mobile Menu */}
        <div
          id="mobile-menu"
          className={`lg:hidden overflow-hidden transition-all duration-300 ease-in-out ${
            isMenuOpen ? 'max-h-[calc(100dvh_-_4.5rem_-_env(safe-area-inset-top))] overflow-y-auto opacity-100' : 'max-h-0 opacity-0'
          }`}
        >
          <div className="border-t border-white/20 mt-2 pt-4 pb-4">
            <ul className="flex flex-col gap-2">
              <NavItems
                variant="mobile"
                user={user}
                isActive={isActive}
                onNavigate={closeMenu}
                onLogout={() => {
                  closeMenu();
                  logout();
                }}
              />
            </ul>
          </div>
        </div>
      </div>
    </nav>
  );
};

export default Navbar;
