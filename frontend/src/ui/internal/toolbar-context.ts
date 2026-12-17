import { createContext, useContext } from 'react';

export type ToolbarVariant = 'standard' | 'vibrant';

export const ToolbarContext = createContext<ToolbarVariant | undefined>(undefined);

export function useToolbarVariant(): ToolbarVariant | undefined {
  return useContext(ToolbarContext);
}
