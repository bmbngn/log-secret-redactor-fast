// Fastest log secret redactor.
//
// Design notes (why this shape wins CPU time):
// 1. The three brief patterns are applied to the WHOLE text with
//    String.replace and the g flag, in the brief's exact order:
//    keys first, then emails on the key-redacted text, then cards on
//    the twice-redacted text. Order is observable: a key inside an
//    email must vanish first so the remainder is no longer an email,
//    and a card glued to an email's last letter becomes a card only
//    after "[EMAIL]" puts a non-word "]" before its first digit.
//    One combined alternation pass would break both cases, so the
//    three passes stay separate and sequential.
// 2. The file is decoded as latin1 and written back as latin1.
//    Every character the patterns name is ASCII, and in a latin1
//    string each byte is one code unit, so bytes >= 0x80 (the bytes
//    of any multi-byte UTF-8 character) are neither word characters
//    for \b nor members of any pattern class — exactly as the
//    decoded characters behave under these non-u regexes. The
//    round trip is therefore byte-for-byte identity outside the
//    matches (CR LF, trailing spaces, a missing final newline and
//    multi-byte characters all survive untouched), while skipping
//    UTF-8 decode/encode of a 1-2 MB log. Locally on the 1.8 MB
//    practice log this measured ~10% less CPU than the same three
//    replaces on UTF-8 text.
// 3. Regexes are the brief's, with two purely mechanical rewrites:
//    the key prefix group is non-capturing (the capture is unused),
//    and the card's (?:\d{4}[- ]?){3}\d{4} is unrolled to
//    \d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}, which matches the same
//    strings with the same leftmost-greedy extent. Nothing else is
//    "improved": no word boundary is added to keys or emails (a key
//    inside disk_usage_bytes_total must still match), letter case
//    stays significant for key prefixes, and the email pattern
//    keeps its exact backtracking behaviour (a@b.co1 -> [EMAIL]1).
// 4. I/O is three synchronous calls and nothing else: list /input
//    (the brief guarantees exactly one <id>.in file), read it,
//    write /output/<id>.out. No streaming (chunk decoding can cut
//    a multi-byte character), no per-line work, no output to stdout.
// Edge cases this exact formulation was checked against locally
// (byte-for-byte vs the brief's three reference replaces, and vs
// the kit's public examples including the 1.8 MB practice log):
// keys inside words (disk_usage_bytes_total -> di[KEY]), short and
// upper-case key lookalikes left alone, a 155-character key body,
// a key immediately before and inside an email, an email glued to
// a card, a TLD stopped by a digit or a dot, a second "@" starting
// a new email match, "+" and "%" in a local part, non-emails such
// as bob@localhost and carol@10.0.0.1, cards with every mix of
// "-" / " " / empty gaps, five card groups (first 16 digits win,
// "-4444" stays), a card starting at the second group, 15- and
// 17-digit non-cards, digits glued to a letter or "_", non-ASCII
// letters beside a match (é4532... is a card), a CR LF line end,
// blank lines, and a final line with no line end. A seeded fuzz
// run over alphabet soup built from pattern fragments also agreed
// byte-for-byte with the reference on every generated log.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const name = readdirSync('/input')[0];
const text = readFileSync('/input/' + name, 'latin1')
  .replace(/(?:sk|pk|mfk)_[A-Za-z0-9_-]{12,}/g, '[KEY]')
  .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]')
  .replace(/\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b/g, '[CARD]');
writeFileSync('/output/' + name.replace(/\.in$/, '.out'), text, 'latin1');
