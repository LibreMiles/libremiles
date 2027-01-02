import type { PartnerAuthHandoffStatus } from '../authHandoff';
import { emiratesPage } from './index';

/**
 * The saved store is checked first. Switch only on Emirates' initial,
 * signed-out redirect. Never restart an OTP, a page the member has used,
 * or the document reached after pressing Continue.
 */
export function shouldStartPrivateEmiratesSignIn(
  url: string,
  status: PartnerAuthHandoffStatus,
  privateSession: boolean,
  memberInteracted: boolean,
): boolean {
  if (
    privateSession ||
    memberInteracted ||
    status !== 'automatic' ||
    emiratesPage(url) !== 'login'
  )
    return false;
  return (
    new URL(url).pathname.replace(/\/$/, '') === '/in/english/sso/v2/login'
  );
}
