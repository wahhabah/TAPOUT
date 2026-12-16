import type { RequestHandler } from "express";
import { createUserSupabase } from "../lib/supabase";

export const optionalAuth: RequestHandler = async (req, res, next) => {
  const token = req.header("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    next();
    return;
  }
  try {
    const supabase = createUserSupabase(token);
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({ error: "Your session has expired. Sign in again." });
      return;
    }
    res.locals.userId = data.user.id;
    res.locals.user = data.user;
    res.locals.supabase = supabase;
    next();
  } catch {
    res.status(401).json({ error: "Your session could not be verified." });
  }
};

export const requireAuth: RequestHandler = async (req, res, next) => {
  const token = req.header("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    res.status(401).json({ error: "Sign in to continue" });
    return;
  }
  try {
    const supabase = createUserSupabase(token);
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({ error: "Your session has expired. Sign in again." });
      return;
    }
    res.locals.userId = data.user.id;
    res.locals.user = data.user;
    res.locals.supabase = supabase;
    next();
  } catch {
    res.status(401).json({ error: "Your session could not be verified." });
  }
};
