// Synthetic workspace IDs, not email identities. No privileged key in this client.
const Cloud = (() => {
  let client,
    user,
    revision = 0,
    pending = Promise.resolve(),
    state = "Local demo",
    blocked = false,
    loading = false;
  const tag = () => {
    let e = document.getElementById("account");
    if (e) e.textContent = state;
  };
  const set = (s) => {
    state = s;
    tag();
  };
  async function init() {
    if (client) return client;
    const { createClient } =
      await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm");
    return (client = createClient(TF_CONFIG.url, TF_CONFIG.key, {
      auth: { storageKey: "tf-auth-v2", detectSessionInUrl: false },
    }));
  }
  function save() {
    if (!user) {
      localStorage.setItem(key, JSON.stringify(cases));
      return;
    }
    if (blocked || loading) return;
    const packet = structuredClone(cases);
    set("Saving…");
    pending = pending
      .then(async () => {
        if (blocked) return;
        const session = await client.auth.getSession();
        if (session.data.session?.user.id !== user.id)
          throw Error("Account changed. Reload the workspace.");
        const { data, error } = await client.rpc("save_desk", {
          expected: revision,
          packet,
        });
        if (error) throw error;
        revision = data;
        set("Cloud saved · v" + data);
      })
      .catch((e) => {
        blocked = true;
        set("Not saved · check sync");
        alert(
          "Cloud save stopped. " +
            e.message +
            " Export your work before reloading.",
        );
      });
    return pending;
  }
  async function load(session) {
    loading = true;
    try {
      const { data, error } = await client
        .from("desk_history")
        .select("revision,files")
        .order("revision", { ascending: false })
        .limit(1);
      if (error) throw error;
      user = session.user;
      revision = data[0]?.revision || 0;
      cases = data[0]?.files || Engine.samples.map(make);
      selected = 0;
      query = "";
      filter = "All";
      tab = "Review";
      loading = false;
      set("Cloud saved · v" + revision);
      if (!revision) await save();
      render();
    } finally {
      loading = false;
    }
  }
  async function start() {
    if (!localStorage.getItem("tf-auth-v2")) return;
    try {
      document.querySelector("main").inert = true;
      document.querySelector("header").inert = true;
      set("Connecting…");
      await init();
      let { data } = await client.auth.getSession();
      if (data.session) await load(data.session);
      else set("Local demo");
    } catch {
      set("Local demo · offline");
    } finally {
      document.querySelector("main").inert = false;
      document.querySelector("header").inert = false;
    }
  }
  function open() {
    if (user) {
      show(
        "Private workspace",
        "<p>" +
          esc(user.email.split("@")[0]) +
          " · " +
          esc(state) +
          "</p><p>Cloud revisions are isolated by account. Roles are simulated inside your workspace. Use only synthetic records.</p>" +
          button("View saved revisions", "Cloud.history()") +
          " " +
          button("Sign out", "Cloud.leave()"),
      );
      return;
    }
    show(
      "Private workspace",
      '<p>Sign in to reopen files on another device, or create an isolated workspace with six fresh samples. Local edits stay on this device.</p><label>Workspace username<input id="uname" autocomplete="username" placeholder="6–30 letters, numbers or hyphens"></label><label>Passphrase<input type="password" id="pass" autocomplete="current-password" placeholder="At least 12 characters"></label><p class=muted>Use a unique demo passphrase. No email or recovery. Only synthetic records. Saved to Supabase in Ireland.</p><div class=row>' +
        button("Sign in", "Cloud.login(false)", "primary") +
        button("Create workspace", "Cloud.login(true)") +
        "</div>",
    );
  }
  async function login(create) {
    let name = $("uname").value.toLowerCase().trim(),
      password = $("pass").value;
    if (!/^[a-z0-9][a-z0-9-]{5,29}$/.test(name) || password.length < 12)
      return fail(
        "Choose a valid username and a passphrase of at least 12 characters.",
      );
    let buttons = $("modal").querySelectorAll("button");
    buttons.forEach((b) => (b.disabled = true));
    try {
      await init();
      let { data, error } = await client.auth[
        create ? "signUp" : "signInWithPassword"
      ]({ email: name + "@example.com", password });
      if (error) throw error;
      if (!data.session) throw Error("No session returned. Try signing in.");
      await load(data.session);
      closeBox();
    } catch (e) {
      fail(e.message);
    } finally {
      buttons.forEach((b) => (b.disabled = false));
    }
  }
  async function history() {
    let { data, error } = await client
      .from("desk_history")
      .select("revision,saved_at")
      .order("revision", { ascending: false })
      .limit(25);
    if (error) return fail(error.message);
    show(
      "Server history",
      data
        .map(
          (x) =>
            "<p>v" +
            x.revision +
            " · " +
            new Date(x.saved_at).toLocaleString() +
            " " +
            button("Inspect", "Cloud.inspect(" + x.revision + ")") +
            "</p>",
        )
        .join(""),
    );
  }
  async function inspect(n) {
    let { data, error } = await client
      .from("desk_history")
      .select("files")
      .eq("revision", n)
      .single();
    if (error) return fail(error.message);
    show(
      "Read-only snapshot · v" + n,
      button("Back to revisions", "Cloud.history()") + pre(data.files),
    );
  }
  async function leave() {
    await pending;
    await client.auth.signOut({ scope: "local" });
    location.reload();
  }
  return {
    save,
    open,
    login,
    start,
    history,
    inspect,
    leave,
    tag,
    get active() {
      return !!user;
    },
    get name() {
      return user?.email?.split("@")[0] || "";
    },
    get state() {
      return state;
    },
  };
})();
