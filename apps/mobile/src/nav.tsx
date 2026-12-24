import { createContext, useContext } from 'react';
import type { ComplianceKind } from '@open-autolog/shared';

/** A plain stack of screens; keeps native dependencies to a minimum. */
export type Route =
  | { name: 'home' }
  | { name: 'vehicle'; id: string }
  | { name: 'vehicleForm'; id?: string }
  | { name: 'compliance'; vehicleId: string; kind: ComplianceKind; id?: string; renew?: boolean }
  | { name: 'maintenance'; vehicleId: string; id?: string }
  | { name: 'odometer'; vehicleId: string }
  | { name: 'reminder'; vehicleId: string; id?: string }
  | { name: 'crop'; attachmentId: string }
  | { name: 'document'; vehicleId: string }
  | { name: 'settings' }
  | { name: 'connect' };

export interface Nav {
  push: (r: Route) => void;
  pop: () => void;
  /** Leaves the current screen and opens another in its place. */
  replace: (r: Route) => void;
}

export const NavContext = createContext<Nav>({ push: () => {}, pop: () => {}, replace: () => {} });
export const useNav = () => useContext(NavContext);
