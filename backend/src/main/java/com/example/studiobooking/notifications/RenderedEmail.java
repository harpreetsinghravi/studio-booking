package com.example.studiobooking.notifications;

/** A message ready to send: subject, plain text and HTML (multipart/alternative, ADR-005 §3). */
record RenderedEmail(String subject, String text, String html) {}
