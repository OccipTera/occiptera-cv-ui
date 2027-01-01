import { Link } from '@tanstack/react-router';
import { NotificationCenter } from '@/features/notifications/NotificationCenter.tsx';
import { UserMenu } from '@/features/auth/UserMenu.tsx';
import { UploadsIndicator } from '@/features/uploads/UploadsIndicator.tsx';
import { BrandLogo } from '@/shared/ui/BrandLogo.tsx';
import './Shell.css';

/** The bar across the top: the logo, the notifications and who is signed in. */
export function Topbar() {
  return (
    <header className="topbar">
      <Link to="/" className="topbar-home" aria-label="OccipLab home">
        <BrandLogo className="topbar-logo" />
      </Link>
      <div className="topbar-right">
        <UploadsIndicator />
        <NotificationCenter />
        <UserMenu />
      </div>
    </header>
  );
}
