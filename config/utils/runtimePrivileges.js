function dropRuntimePrivileges(runtime = process) {
  const { RENTALHUB_RUNTIME_UID: configuredUser, RENTALHUB_RUNTIME_GID: configuredGroup } = runtime.env;
  if (configuredUser === undefined && configuredGroup === undefined) return;

  const parseId = value => {
    if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value)) return null;
    const id = Number(value);
    return Number.isSafeInteger(id) && id <= 2147483647 ? id : null;
  };
  const uid = parseId(configuredUser);
  const gid = parseId(configuredGroup);
  if (runtime.platform !== 'linux' || uid === null || gid === null) {
    throw new Error('Runtime privilege configuration requires non-root Linux user and group IDs.');
  }

  if (runtime.getuid() === 0) {
    runtime.setgroups([]);
    runtime.setgid(gid);
    runtime.setuid(uid);
  }

  if (runtime.getuid() !== uid || runtime.getgid() !== gid || runtime.getgroups().includes(0)) {
    throw new Error('Amana RentalHub could not start with its restricted service identity.');
  }
}

module.exports = { dropRuntimePrivileges };
