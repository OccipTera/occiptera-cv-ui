import { Link } from '@tanstack/react-router';
import { NotificationCenter } from '@/features/notifications/NotificationCenter.tsx';
import { UserMenu } from '@/features/auth/UserMenu.tsx';
import { UploadsIndicator } from '@/features/uploads/UploadsIndicator.tsx';
import { useThemeState } from '@/features/settings/themeState.ts';
import './Shell.css';

/** The bar across the top: the logo, the notifications and who is signed in. */
export function Topbar() {
  const theme = useThemeState((s) => s.effective);

  return (
    <header className="topbar">
      <Link to="/" className="topbar-home" aria-label="OccipTera Foundry home">
        <img className="topbar-logo" src={theme === 'dark' ? '/occiptera-logo-dark.png' : '/occiptera-logo-light.png'} alt="" />
      </Link>
      <div className="topbar-right">
        <UploadsIndicator />
        <NotificationCenter />
        <UserMenu />
      </div>
    </header>
  );
}
