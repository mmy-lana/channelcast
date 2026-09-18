import { supabase } from '../lib/supabaseClient';
import type { UUID } from '../types';

/**
 * useMessageReactions — consumes the atomic `toggle_reaction` RPC.
 *
 * The stored procedure deletes-then-inserts inside a single statement with
 * conflict-safe handling, eliminating the TOCTOU race between checking and
 * toggling a reaction. Deterministically returns 'added' | 'removed' | 'noop'.
 */
export function useMessageReactions() {
  async function toggleReaction(
    messageId: UUID,
    reactionCode: string,
  ): Promise<'added' | 'removed' | 'noop'> {
    const { data, error } = await supabase.rpc('toggle_reaction', {
      p_message_id: messageId,
      p_reaction_code: reactionCode,
    });

    if (error || !data || data.length === 0) {
      return 'noop';
    }

    return data[0].action;
  }

  return {
    toggleReaction,
  };
}