-- Optional server-side moderation backstop (SEC-003).
--
-- Context: the application masks profanity client-side (src/utils/text.ts,
-- maskProfanity) at message send/edit time only. That masking is cosmetic and
-- bypassable: any client holding the publishable key can insert or update
-- unmasked text through PostgREST, and the schema enforces no content policy
-- beyond the length/emptiness checks. This migration adds server-side
-- enforcement so moderation no longer depends on client cooperation.
--
-- Status: DOCUMENTED, NOT DEPLOYED. This file ships with the repository as an
-- optional migration and is intentionally NOT applied to the production
-- Supabase project by default. To enable enforcement, paste this file into the
-- Supabase SQL Editor and run it after the initial schema (same flow as
-- 20260918084349_initial_schema.sql). It is idempotent (create or replace /
-- drop-and-recreate trigger) and can be applied or reverted at any time.
--
-- Fidelity notes vs. the client matcher (src/utils/text.ts):
--   * The dictionary below mirrors PROFANITY_WORDS verbatim (English, Spanish,
--     Indonesian/Malay, French, German; raw forms kept for traceability).
--   * Matching is whole-word (\m ... \M), case-insensitive, with per-character
--     classes that fold the client's diacritic and leet-speak substitutions
--     ("cabrón"/"cabron", "sh1t", "b@dword") into one pattern per word.
--   * Replacement is one asterisk per matched character, as client-side.
--   * Approximation: PostgreSQL \m/\M word boundaries use the engine's word
--     constituents (letters, digits, underscore) whereas the client folds to
--     [a-z0-9] before boundary checks; rare edge cases around underscore and
--     leet characters adjacent to a word may mask slightly differently. The
--     client trie remains the richer cosmetic layer; this trigger is the
--     enforcement backstop.

-- Character class for one dictionary character: every diacritic or leet
-- spelling that the client folds to the same base character is accepted.
-- Characters outside the fold map (including 'ß') match themselves; the
-- dictionary therefore keeps both "scheiße" and "scheisse" style entries.
create or replace function public.moderation_char_class(ch text)
returns text
language sql
stable
parallel safe
as $$
  select case translate(lower(ch),
    'àáâäãåāăąçćčèéêëēėęìíîïīñńòóôöõøōùúûüūýÿ',
    'aaaaaaaaaccceeeeeeeiiiiinnooooooouuuuuyy')
    when 'a' then '[aàáâäãåāăą@4]'
    when 'b' then '[b8]'
    when 'c' then '[cçćč]'
    when 'e' then '[eèéêëēėę3]'
    when 'g' then '[g69]'
    when 'i' then '[iìíîïī1]'
    when 'n' then '[nñń]'
    when 'o' then '[oòóôöõøō0]'
    when 's' then '[s$5]'
    when 't' then '[t7+]'
    when 'u' then '[uùúûüū]'
    when 'y' then '[yýÿ]'
    else translate(lower(ch),
      'àáâäãåāăąçćčèéêëēėęìíîïīñńòóôöõøōùúûüūýÿ',
      'aaaaaaaaaccceeeeeeeiiiiinnooooooouuuuuyy')
  end;
$$;

-- Whole-word regex pattern for one dictionary word: one character class per
-- character, so the matched span is always exactly length(word) characters.
create or replace function public.moderation_pattern(word text)
returns text
language sql
stable
parallel safe
as $$
  select coalesce(
    string_agg(public.moderation_char_class(ch), '' order by ord),
    ''
  )
  from unnest(string_to_array(word, null)) with ordinality as t(ch, ord);
$$;

-- Mirrors PROFANITY_WORDS in src/utils/text.ts (same order and grouping).
create or replace function public.moderation_dictionary()
returns text[]
language sql
stable
parallel safe
as $$
  select array[
    -- English
    'ass', 'arse', 'asshole', 'arsehole', 'badass', 'bastard', 'bastards',
    'bitch', 'bitches', 'bitching', 'bitchy', 'bloody', 'bollocks',
    'bugger', 'bullshit', 'cocksucker', 'cock', 'crap', 'cunt', 'cunts',
    'damn', 'damned', 'dick', 'dickhead', 'dicks', 'douche', 'douchebag',
    'dumbass', 'fag', 'faggot', 'faggots', 'fuck', 'fucked', 'fucker',
    'fuckers', 'fuckface', 'fuckhead', 'fucking', 'fucktard', 'fucks',
    'fuckwit', 'goddamn', 'goddamned', 'goddamnit', 'jackass', 'jackoff',
    'motherfucker', 'motherfuckers', 'motherfucking', 'nigga', 'niggas',
    'nigger', 'niggers', 'piss', 'pissed', 'pissing', 'prick', 'pricks',
    'pussy', 'pussies', 'retard', 'retarded', 'retards', 'shit', 'shitbag',
    'shitface', 'shithead', 'shits', 'shitstain', 'shitty', 'shite', 'slut',
    'sluts', 'sonofabitch', 'twat', 'twats', 'wanker', 'wankers', 'whore',
    'whores',
    -- Spanish
    'puta', 'putas', 'puto', 'putos', 'joder', 'jodes', 'jodido', 'jodida',
    'jodidos', 'jodidas', 'coño', 'coños', 'cojones', 'cabrón', 'cabrones',
    'cabrona', 'cabronas', 'pendejo', 'pendejos', 'pendeja', 'pendejas',
    'mierda', 'gilipollas', 'maricón', 'maricones', 'maricona', 'carajo',
    'mamón', 'mamona', 'zorra', 'zorras', 'perra', 'perras', 'imbécil',
    'imbecil', 'estúpido', 'estupido', 'hijueputa', 'hijoputa', 'hijaputa',
    'malparido', 'verga', 'vergas', 'chingar', 'chinga', 'chingado',
    'chingada',
    -- Indonesian / Malay
    'anjing', 'babi', 'bangsat', 'bajingan', 'kampret', 'keparat',
    'kontol', 'kntl', 'memek', 'ngentot', 'tai', 'tolol', 'goblok',
    'bego', 'brengsek', 'jancok', 'sial', 'setan', 'monyet', 'puki',
    'pukimak', 'pantek',
    -- French
    'merde', 'putain', 'putains', 'connard', 'connards', 'connasse',
    'connasses', 'con', 'cons', 'salope', 'salopes', 'pute', 'putes',
    'enculé', 'enculés', 'enculée', 'encule', 'enculer', 'bordel',
    'chier', 'batard', 'batards', 'salaud', 'salauds', 'couillon',
    'niquer', 'nique', 'enculure', 'trouduc', 'morue',
    -- German
    'scheiße', 'scheisse', 'scheiss', 'arsch', 'arschloch', 'verdammt',
    'verdammte', 'mist', 'fotze', 'fotzen', 'hure', 'huren', 'wichser',
    'wichsen', 'kacke', 'kacken', 'schlampe', 'schlampen', 'blödmann',
    'blodmann', 'miststück', 'miststuck', 'ficker', 'ficken', 'fick',
    'verpiss', 'verpissen'
  ];
$$;

-- Masks every whole-word dictionary match with asterisks, one per character.
-- Returns the input unchanged when nothing matches.
create or replace function public.mask_profanity(input text)
returns text
language plpgsql
stable
parallel safe
set search_path = public, pg_temp
as $$
declare
  word text;
  pattern text;
  masked text := input;
begin
  if input is null or length(input) = 0 then
    return input;
  end if;
  foreach word in array public.moderation_dictionary() loop
    pattern := '\m' || public.moderation_pattern(word) || '\M';
    masked := regexp_replace(masked, pattern, repeat('*', length(word)), 'gi');
  end loop;
  return masked;
end;
$$;

-- Trigger: enforce masking on message insert/update, so direct PostgREST
-- writes are moderated exactly like client-originated ones. The reply preview
-- carries a denormalized content field and is masked as well. Applied before
-- the content length/emptiness checks, which masking never violates (a masked
-- span stays the same length and non-empty input stays non-empty).
create or replace function public.enforce_message_moderation()
returns trigger as $$
begin
  new.content := public.mask_profanity(new.content);
  if new.reply_snapshot is not null and new.reply_snapshot ? 'content' then
    new.reply_snapshot := jsonb_set(
      new.reply_snapshot,
      '{content}',
      to_jsonb(public.mask_profanity(new.reply_snapshot->>'content'))
    );
  end if;
  return new;
end;
$$ language plpgsql
set search_path = public, pg_temp;

drop trigger if exists moderate_message_content on public.messages;
create trigger moderate_message_content
  before insert or update on public.messages
  for each row execute function public.enforce_message_moderation();

-- Force PostgREST schema cache refresh (migration convention)
notify pgrst, 'reload schema';
