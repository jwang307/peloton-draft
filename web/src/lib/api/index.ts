import { supabase } from '../supabase';
import { LocalDemoBackend } from './localDemoBackend';
import { SupabaseBackend } from './supabaseBackend';
import type { PelotonBackend } from './types';

export const backend: PelotonBackend = supabase
  ? new SupabaseBackend(supabase)
  : new LocalDemoBackend();

export type { PelotonBackend } from './types';
