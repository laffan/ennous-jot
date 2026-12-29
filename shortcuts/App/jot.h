// Jot's Rust half, as the actions see it: src-tauri/src/shortcuts.rs.
// The app target's bridging header.
#ifndef JOT_H
#define JOT_H

#include <stdbool.h>

bool jot_new_doc(const char *text, char **answer);
void jot_follow(const char *link);
void jot_free(char *s);

#endif
