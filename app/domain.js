(function (root) {
  "use strict";

  const SCHEMA_VERSION = 1;
  const arr = (v) => Array.isArray(v) ? v : [];
  const obj = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : {};
  const clean = (v) => String(v ?? "").trim();

  function stableId(prefix, value) {
    const s = String(value);
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return prefix + "-" + (h >>> 0).toString(16).padStart(8, "0");
  }

  function modelKey(info) {
    return [clean(info.vendor) || "unknown", clean(info.modelId), clean(info.version) || "unknown"].join("::");
  }

  function ensureModelVersion(state, info) {
    const modelId = clean(info.modelId);
    if (!modelId) return null;
    const normalized = {
      vendor: clean(info.vendor) || "unknown",
      modelId,
      version: clean(info.version) || "unknown",
      displayName: clean(info.displayName) || modelId,
    };
    const key = modelKey(normalized);
    let model = state.modelVersions.find((m) => modelKey(m) === key);
    if (!model) {
      model = {
        id: stableId("model", key),
        ...normalized,
        capabilities: arr(info.capabilities).filter((x) => typeof x === "string"),
        capabilityEvidence: arr(info.capabilityEvidence),
        capabilityStatus: clean(info.capabilityStatus) || "待补充",
        source: clean(info.source) || "user-or-migration",
        updatedAt: clean(info.updatedAt) || null,
      };
      state.modelVersions.push(model);
    }
    return model;
  }

  function ensureAccountRoute(state, account) {
    const existing = state.accessRoutes.filter((r) => r.accountId === account.id);
    let model = null;
    if (clean(account.model)) {
      // 如果用户已经明确确认了这个型号的厂商/版本，优先沿用已确认档案；
      // 不要在每次加载旧账号时重新生成“未知厂商”档案。
      const confirmed = state.modelVersions.find((m) =>
        arr(account.modelVersionIds).includes(m.id) &&
        m.modelId === account.model && m.vendor && m.vendor !== "unknown");
      // 旧数据中的 platform 是账号/接入提供方，绝不拿它推断底层模型厂商。
      model = confirmed || ensureModelVersion(state, {
        vendor: account.modelVendor || "unknown",
        modelId: account.model,
        version: account.modelVersion || "unknown",
        displayName: account.modelName || account.model,
        capabilities: [],
        capabilityEvidence: [],
        capabilityStatus: "待补充",
        source: "legacy-migration",
      });
    }

    let route = existing.find((r) => r.legacyPrimary) || existing[0];
    if (!route) {
      route = {
        id: stableId("route", account.id + "::primary"),
        accountId: account.id,
        providerId: clean(account.platform) || "unknown",
        kind: account.mode === "web" ? "official-web" :
          account.mode === "local" ? "local-runtime" :
          account.mode === "key" ? "api" : "account-session",
        endpoint: clean(account.apiBase),
        runtimeId: null,
        modelVersionIds: [],
        capabilityLevel: 0,
        capabilityStatus: "未验证",
        legacyPrimary: true,
      };
      state.accessRoutes.push(route);
    }
    route.modelVersionIds = arr(route.modelVersionIds);
    if (model && !route.modelVersionIds.includes(model.id)) route.modelVersionIds.push(model.id);
    account.accessRouteIds = [...new Set([...arr(account.accessRouteIds), route.id])];
    account.modelVersionIds = [...new Set([...arr(account.modelVersionIds), ...(model ? [model.id] : [])])];
    if (!account.primaryAccessRouteId) account.primaryAccessRouteId = route.id;
    return route;
  }

  function ensureLegacyProject(state) {
    const hasOrgMembers = state.accounts.some((a) => {
      let found = false;
      const walk = (n) => {
        if (!n || typeof n !== "object") return;
        if (arr(n.memberIds).includes(a.id) || n.leaderId === a.id) found = true;
        arr(n.children).forEach(walk);
      };
      walk(state.org);
      return found;
    });
    if (!hasOrgMembers) return;
    if (!state.projects.some((p) => p.id === "project-default")) {
      state.projects.push({ id: "project-default", name: "默认项目（迁移）", status: "active", source: "legacy-migration" });
    }
    const roleByName = new Map(state.roles.map((r) => [r.name, r]));
    const flattenGroups = (node, parentId = null) => {
      if (!node || typeof node !== "object") return;
      if (!state.groups.some((g) => g.id === node.id)) {
        state.groups.push({
          id: node.id, projectId: "project-default", name: clean(node.name) || "未命名小组",
          parentId, source: "legacy-migration",
        });
      }
      if (!state.channels.some((c) => c.id === "channel-" + node.id)) {
        state.channels.push({
          id: "channel-" + node.id, projectId: "project-default", groupId: node.id,
          name: clean(node.name) || "小组群聊", source: "legacy-migration",
        });
      }
      arr(node.children).forEach((child) => flattenGroups(child, node.id));
    };
    flattenGroups(state.org);
    const ensureRole = (name) => {
      const roleName = clean(name) || "成员";
      if (!roleByName.has(roleName)) {
        const role = { id: stableId("role", roleName), name: roleName, source: "legacy-migration" };
        roleByName.set(roleName, role);
        state.roles.push(role);
      }
      return roleByName.get(roleName);
    };
    const addMember = (node, accountId, isLeader) => {
      const account = state.accounts.find((a) => a.id === accountId);
      if (!account) return;
      const role = ensureRole(isLeader ? "组长" : (account.role || "成员"));
      const id = stableId("member", "project-default::" + node.id + "::" + accountId + "::" + role.id);
      if (!state.projectMembers.some((m) => m.id === id)) {
        state.projectMembers.push({
          id, projectId: "project-default", groupId: node.id, accountId,
          modelVersionId: account.modelVersionIds?.[0] || null,
          accessRouteId: account.primaryAccessRouteId || null,
          roleId: role.id, sessionId: null, status: "active",
          source: "legacy-migration",
        });
      }
    };
    const walk = (node) => {
      if (!node || typeof node !== "object") return;
      arr(node.memberIds).forEach((id) => addMember(node, id, node.leaderId === id));
      if (node.leaderId && !arr(node.memberIds).includes(node.leaderId)) addMember(node, node.leaderId, true);
      arr(node.children).forEach(walk);
    };
    walk(state.org);
  }

  function migrateState(input) {
    const state = obj(input);
    state.accounts = arr(state.accounts).filter((a) => a && typeof a === "object");
    state.modelVersions = arr(state.modelVersions);
    state.accessRoutes = arr(state.accessRoutes);
    state.runtimeInstances = arr(state.runtimeInstances);
    state.sessions = arr(state.sessions);
    state.projects = arr(state.projects);
    state.groups = arr(state.groups);
    state.roles = arr(state.roles);
    state.channels = arr(state.channels);
    state.projectMembers = arr(state.projectMembers);
    state.sharedArtifacts = arr(state.sharedArtifacts);
    state.projectKnowledge = arr(state.projectKnowledge);
    state.projectKnowledgeHistory = arr(state.projectKnowledgeHistory);
    state.projectTaskRuns = arr(state.projectTaskRuns);
    state.projectKnowledgeGrants = arr(state.projectKnowledgeGrants);
    state.schemaVersion = SCHEMA_VERSION;

    for (const account of state.accounts) {
      if (!account || typeof account.id !== "string" || !account.id) continue;
      ensureAccountRoute(state, account);
    }
    ensureLegacyProject(state);
    for (const project of state.projects) {
      if (!state.channels.some((channel) => channel.projectId === project.id && !channel.groupId)) {
        state.channels.push({
          id: stableId("project-channel", project.id), projectId: project.id,
          groupId: null, name: project.name + "项目总群", source: "project-overview",
        });
      }
    }
    return state;
  }


  function uniqueStableId(prefix, value, items) {
    const base = stableId(prefix, value);
    const used = new Set(arr(items).map((item) => item && item.id));
    if (!used.has(base)) return base;
    let suffix = 2;
    while (used.has(base + "-" + suffix)) suffix++;
    return base + "-" + suffix;
  }

  function createProject(state, name) {
    migrateState(state);
    const projectName = clean(name);
    if (!projectName) throw new Error("项目名称不能为空");
    const project = { id: uniqueStableId("project", projectName + "::" + Date.now(), state.projects), name: projectName, status: "active", createdAt: new Date().toISOString() };
    state.projects.push(project);
    state.channels.push({ id: stableId("project-channel", project.id), projectId: project.id,
      groupId: null, name: project.name + "项目总群", source: "project-overview" });
    return project;
  }
  function createProjectGroup(state, projectId, name, parentId = null) {
    migrateState(state);
    if (!state.projects.some((p) => p.id === projectId)) throw new Error("项目不存在");
    const groupName = clean(name);
    if (!groupName) throw new Error("小组名称不能为空");
    const parent = parentId ? state.groups.find((g) => g.id === parentId && g.projectId === projectId) : null;
    if (parentId && !parent) throw new Error("上级小组不存在或不属于当前项目");
    const group = { id: uniqueStableId("group", projectId + "::" + groupName + "::" + Date.now(), state.groups), projectId, name: groupName, parentId: parent?.id || null, createdAt: new Date().toISOString() };
    state.groups.push(group);
    state.channels.push({ id: stableId("channel", group.id), projectId, groupId: group.id, name: groupName + "群聊", source: "project" });
    return group;
  }
  function createProjectRole(state, projectId, name, description = "") {
    migrateState(state);
    if (!state.projects.some((p) => p.id === projectId)) throw new Error("项目不存在");
    const roleName = clean(name);
    if (!roleName) throw new Error("职位名称不能为空");
    const role = { id: uniqueStableId("role", projectId + "::" + roleName + "::" + Date.now(), state.roles), projectId, name: roleName, description: clean(description), source: "user" };
    state.roles.push(role);
    return role;
  }
  function assignProjectMember(state, projectId, groupId, accountId, roleId) {
    migrateState(state);
    if (!state.projects.some((p) => p.id === projectId)) throw new Error("项目不存在");
    if (!state.groups.some((g) => g.id === groupId && g.projectId === projectId)) throw new Error("小组不存在或不属于当前项目");
    if (!state.accounts.some((a) => a.id === accountId)) throw new Error("账号不存在");
    if (!state.roles.some((r) => r.id === roleId && (r.projectId === projectId || (!r.projectId && projectId === "project-default")))) throw new Error("职位不存在或不属于当前项目");
    const member = { id: uniqueStableId("member", projectId + "::" + groupId + "::" + accountId + "::" + roleId + "::" + Date.now(), state.projectMembers), projectId, groupId, accountId, roleId, modelVersionId: null, accessRouteId: null, sessionId: null, status: "active", source: "user" };
    state.projectMembers.push(member);
    return member;
  }
  function getProjectWorkspace(state, projectId) {
    const project = arr(state.projects).find((p) => p.id === projectId);
    if (!project) throw new Error("项目不存在");
    const groups = arr(state.groups).filter((g) => g.projectId === projectId);
    const groupIds = new Set(groups.map((g) => g.id));
    return {
      project, groups,
      roles: arr(state.roles).filter((r) => r.projectId === projectId || (!r.projectId && projectId === "project-default")),
      members: arr(state.projectMembers).filter((m) => m.projectId === projectId && groupIds.has(m.groupId)),
      channels: arr(state.channels).filter((c) => c.projectId === projectId),
      artifacts: arr(state.sharedArtifacts).filter((a) => a.projectId === projectId && a.status === "submitted"),
      pendingArtifacts: arr(state.sharedArtifacts).filter((a) => a.projectId === projectId && a.status !== "submitted"),
    };
  }

  function linkModelToAccount(state, accountId, info, routeId) {
    migrateState(state);
    const account = state.accounts.find((a) => a.id === accountId);
    if (!account) throw new Error("账号不存在");
    const model = ensureModelVersion(state, info);
    if (!model) throw new Error("必须填写精确模型 ID");
    let route = routeId ? state.accessRoutes.find((r) => r.id === routeId && r.accountId === accountId) : null;
    if (!route) route = state.accessRoutes.find((r) => r.accountId === accountId && r.id === account.primaryAccessRouteId);
    if (!route) throw new Error("账号没有可用接入入口");
    route.modelVersionIds = arr(route.modelVersionIds);
    if (!route.modelVersionIds.includes(model.id)) route.modelVersionIds.push(model.id);
    const replaceableUnknownIds = state.modelVersions.filter((m) =>
      m.vendor === "unknown" && m.modelId === model.modelId && m.version === "unknown" && m.id !== model.id
    ).map((m) => m.id);
    if (replaceableUnknownIds.length) {
      const obsolete = new Set(replaceableUnknownIds);
      account.modelVersionIds = arr(account.modelVersionIds).filter((id) => !obsolete.has(id));
      route.modelVersionIds = arr(route.modelVersionIds).filter((id) => !obsolete.has(id));
    }
    account.modelVersionIds = [...new Set([...arr(account.modelVersionIds), model.id])];
    return { account, route, model };
  }

  function setProjectMemberModel(state, memberId, modelVersionId, routeId) {
    migrateState(state);
    const member = state.projectMembers.find((m) => m.id === memberId);
    if (!member) throw new Error("项目成员不存在");
    const account = state.accounts.find((a) => a.id === member.accountId);
    if (!account) throw new Error("成员绑定的账号不存在");
    const model = state.modelVersions.find((m) => m.id === modelVersionId);
    if (!model || !arr(account.modelVersionIds).includes(model.id)) throw new Error("这个模型尚未关联到成员账号");
    const accountRoutes = state.accessRoutes.filter((r) =>
      r.accountId === account.id && arr(account.accessRouteIds).includes(r.id));
    const route = routeId
      ? accountRoutes.find((r) => r.id === routeId)
      : accountRoutes.find((r) => r.id === member.accessRouteId) ||
        accountRoutes.find((r) => r.id === account.primaryAccessRouteId);
    if (!route || !arr(route.modelVersionIds).includes(model.id)) throw new Error("当前接入入口没有关联这个模型");
    member.modelVersionId = model.id;
    member.accessRouteId = route.id;
    return { member, account, model, route };
  }
  function resolveProjectMemberBinding(state, accountId, groupId, projectId) {
    const matches = arr(state.projectMembers).filter((m) =>
      m.accountId === accountId && m.groupId === groupId &&
      (!projectId || m.projectId === projectId) && m.status !== "disabled");
    if (matches.length > 1) return { status: "ambiguous", members: matches, modelVersionId: null };
    if (!matches.length) return { status: "missing", members: [], modelVersionId: null };
    return { status: "unique", members: matches, modelVersionId: matches[0].modelVersionId || null };
  }

  function submitProjectArtifact(state, artifactId, submitterMemberId) {
    migrateState(state);
    const artifact = state.sharedArtifacts.find((a) => a.id === artifactId);
    if (!artifact) throw new Error("成果不存在");
    if (artifact.status === "submitted") return artifact;
    const member = state.projectMembers.find((m) => m.id === submitterMemberId &&
      m.projectId === artifact.projectId && m.groupId === artifact.groupId && m.status !== "disabled");
    if (!member) throw new Error("提交人不是该项目小组的有效成员");
    const role = state.roles.find((r) => r.id === member.roleId);
    if (!role || !/(组长|负责人|项目经理|leader)/i.test(role.name || "")) {
      throw new Error("只有该小组的组长或负责人职位可以正式提交成果");
    }
    artifact.status = "submitted";
    artifact.submittedBy = member.id;
    artifact.submittedAt = new Date().toISOString();
    return artifact;
  }

  function saveProjectKnowledge(state, input) {
    migrateState(state);
    const data = obj(input);
    const projectId = clean(data.projectId);
    const project = state.projects.find((p) => p.id === projectId);
    if (!project) throw new Error("项目不存在");
    const groupId = clean(data.groupId) || null;
    if (groupId && !state.groups.some((g) => g.id === groupId && g.projectId === projectId)) {
      throw new Error("资料所属小组不存在或不属于当前项目");
    }
    const access = clean(data.access) || (groupId ? "group" : "project");
    if (!["group", "project"].includes(access)) throw new Error("资料访问范围无效");
    if (access === "group" && !groupId) throw new Error("小组资料必须指定所属小组");
    const title = clean(data.title), content = String(data.content ?? "").trim();
    if (!title || !content) throw new Error("资料标题和内容不能为空");
    const now = new Date().toISOString();
    const existing = data.id ? state.projectKnowledge.find((x) => x.id === data.id && x.projectId === projectId) : null;
    if (data.id && !existing) throw new Error("资料不存在或不属于当前项目");
    const record = existing || {
      id: uniqueStableId("knowledge", projectId + "::" + title + "::" + now, state.projectKnowledge),
      projectId, createdAt: now, version: 0,
    };
    if (existing) {
      state.projectKnowledgeHistory.push({
        id: uniqueStableId("knowledge-revision", existing.id + "::" + existing.version + "::" + now, state.projectKnowledgeHistory),
        knowledgeId: existing.id, projectId, version: existing.version,
        title: existing.title, content: existing.content, access: existing.access,
        groupId: existing.groupId || null, kind: existing.kind || "资料",
        source: existing.source || "用户录入", confidence: existing.confidence || "待验证",
        verification: existing.verification || "待验证", relatedTaskId: existing.relatedTaskId || null,
        savedAt: now,
      });
    }
    Object.assign(record, {
      groupId, access, title, content,
      kind: clean(data.kind) || "资料",
      source: clean(data.source) || "用户录入",
      confidence: clean(data.confidence) || "待验证",
      verification: clean(data.verification) || "待验证",
      relatedTaskId: clean(data.relatedTaskId) || null,
      version: (record.version || 0) + 1,
      updatedAt: now,
    });
    if (!existing) state.projectKnowledge.unshift(record);
    return record;
  }

  function restoreProjectKnowledgeVersion(state, knowledgeId, revisionId) {
    migrateState(state);
    const item = state.projectKnowledge.find((record) => record.id === knowledgeId);
    if (!item) throw new Error("资料不存在");
    const revision = state.projectKnowledgeHistory.find((entry) =>
      entry.id === revisionId && entry.knowledgeId === knowledgeId &&
      entry.projectId === item.projectId);
    if (!revision) throw new Error("历史版本不存在或不属于这份资料");
    // 回滚内容与描述字段，但保留当前可见范围，避免旧版本无意改变访问权限。
    return saveProjectKnowledge(state, {
      id: item.id, projectId: item.projectId,
      groupId: item.groupId || null, access: item.access,
      title: revision.title, content: revision.content,
      kind: revision.kind, source: revision.source,
      confidence: revision.confidence, verification: revision.verification,
      relatedTaskId: revision.relatedTaskId,
    });
  }

  function getProjectKnowledge(state, projectId, groupId = null) {
    const project = arr(state.projects).find((p) => p.id === projectId);
    if (!project) throw new Error("项目不存在");
    if (groupId && !arr(state.groups).some((g) => g.id === groupId && g.projectId === projectId)) {
      throw new Error("小组不存在或不属于当前项目");
    }
    const owned = arr(state.projectKnowledge).filter((item) =>
      item.projectId === projectId &&
      (item.access === "project" || (groupId && item.access === "group" && item.groupId === groupId))
    );
    const grants = arr(state.projectKnowledgeGrants).filter((grant) =>
      grant.targetProjectId === projectId && grant.status === "active");
    const shared = grants.map((grant) => {
      const source = arr(state.projectKnowledge).find((item) =>
        item.id === grant.knowledgeId && item.projectId === grant.sourceProjectId);
      return source ? {
        ...source, access: "project", groupId: null,
        sharedFromProjectId: grant.sourceProjectId,
        shareGrantId: grant.id,
      } : null;
    }).filter(Boolean);
    return [...owned, ...shared];
  }

  function publishProjectKnowledge(state, knowledgeId, submitterMemberId) {
    migrateState(state);
    const item = state.projectKnowledge.find((x) => x.id === knowledgeId);
    if (!item) throw new Error("资料不存在");
    if (item.access === "project") return item;
    const member = state.projectMembers.find((m) =>
      m.id === submitterMemberId && m.projectId === item.projectId &&
      m.groupId === item.groupId && m.status !== "disabled");
    if (!member) throw new Error("发布人不是该资料所属小组的有效成员");
    const role = state.roles.find((r) => r.id === member.roleId);
    if (!role || !/(组长|负责人|项目经理|leader)/i.test(role.name || "")) {
      throw new Error("只有该小组的组长或负责人职位可以发布项目共享资料");
    }
    state.projectKnowledgeHistory.push({
      id: uniqueStableId("knowledge-revision", item.id + "::" + item.version + "::publish::" + Date.now(), state.projectKnowledgeHistory),
      knowledgeId: item.id, projectId: item.projectId, version: item.version,
      title: item.title, content: item.content, access: item.access,
      groupId: item.groupId, kind: item.kind || "资料",
      source: item.source || "用户录入", confidence: item.confidence || "待验证",
      verification: item.verification || "待验证", relatedTaskId: item.relatedTaskId || null,
      savedAt: new Date().toISOString(),
    });
    item.access = "project";
    item.publishedBy = member.id;
    item.publishedAt = new Date().toISOString();
    item.version += 1;
    item.updatedAt = item.publishedAt;
    return item;
  }

  function shareProjectKnowledge(state, knowledgeId, targetProjectId, submitterMemberId) {
    migrateState(state);
    const item = state.projectKnowledge.find((x) => x.id === knowledgeId);
    if (!item) throw new Error("资料不存在");
    if (!state.projects.some((p) => p.id === targetProjectId)) throw new Error("目标项目不存在");
    if (item.projectId === targetProjectId) throw new Error("不能向资料所属项目重复授权");
    const member = state.projectMembers.find((m) =>
      m.id === submitterMemberId && m.projectId === item.projectId && m.status !== "disabled");
    const groupScoped = item.access === "group";
    if (!member || (groupScoped && member.groupId !== item.groupId)) {
      throw new Error("授权人不是资料所属范围内的有效成员");
    }
    const role = state.roles.find((r) => r.id === member.roleId);
    const allowedRole = groupScoped
      ? /(组长|负责人|项目经理|leader)/i.test(role?.name || "")
      : /(项目经理|总负责人|负责人|leader)/i.test(role?.name || "");
    if (!allowedRole) throw new Error("只有来源小组组长或项目负责人可以授权跨项目共享");
    const existing = state.projectKnowledgeGrants.find((g) =>
      g.knowledgeId === item.id && g.sourceProjectId === item.projectId &&
      g.targetProjectId === targetProjectId && g.status === "active");
    if (existing) return existing;
    const grant = {
      id: uniqueStableId("knowledge-grant", item.id + "::" + targetProjectId, state.projectKnowledgeGrants),
      knowledgeId: item.id, sourceProjectId: item.projectId, targetProjectId,
      sharedByMemberId: member.id, status: "active", createdAt: new Date().toISOString(),
    };
    state.projectKnowledgeGrants.unshift(grant);
    return grant;
  }

  function revokeProjectKnowledgeShare(state, grantId, submitterMemberId) {
    migrateState(state);
    const grant = state.projectKnowledgeGrants.find((g) => g.id === grantId && g.status === "active");
    if (!grant) throw new Error("共享授权不存在或已撤销");
    const item = state.projectKnowledge.find((x) => x.id === grant.knowledgeId && x.projectId === grant.sourceProjectId);
    const member = state.projectMembers.find((m) =>
      m.id === submitterMemberId && m.projectId === grant.sourceProjectId && m.status !== "disabled");
    const groupScoped = item?.access === "group";
    if (!item || !member || (groupScoped && member.groupId !== item.groupId)) {
      throw new Error("撤销人不是资料所属范围内的有效成员");
    }
    const role = state.roles.find((r) => r.id === member.roleId);
    const allowedRole = groupScoped
      ? /(组长|负责人|项目经理|leader)/i.test(role?.name || "")
      : /(项目经理|总负责人|负责人|leader)/i.test(role?.name || "");
    if (!allowedRole) throw new Error("只有来源小组组长或项目负责人可以撤销跨项目共享");
    grant.status = "revoked";
    grant.revokedByMemberId = member.id;
    grant.revokedAt = new Date().toISOString();
    return grant;
  }

  function recordProjectTaskRun(state, input) {
    migrateState(state);
    const data = obj(input);
    const projectId = clean(data.projectId);
    if (!state.projects.some((p) => p.id === projectId)) throw new Error("项目不存在");
    const groupId = clean(data.groupId) || null;
    if (groupId && !state.groups.some((g) => g.id === groupId && g.projectId === projectId)) {
      throw new Error("任务所属小组不存在或不属于当前项目");
    }
    const status = clean(data.status);
    if (!["completed", "partial", "failed", "waiting", "integration"].includes(status)) {
      throw new Error("任务状态无效");
    }
    const task = clean(data.task);
    if (!task) throw new Error("任务内容不能为空");
    const run = {
      id: uniqueStableId("task-run", projectId + "::" + (groupId || "overview") + "::" + Date.now() + "::" + task, state.projectTaskRuns),
      projectId, groupId, channelId: clean(data.channelId) || null,
      task, status, report: String(data.report || ""),
      memberIds: arr(data.memberIds).filter((x) => typeof x === "string"),
      sourceArtifactIds: arr(data.sourceArtifactIds).filter((x) => typeof x === "string"),
      createdAt: new Date().toISOString(),
    };
    state.projectTaskRuns.unshift(run);
    state.projectTaskRuns = state.projectTaskRuns.slice(0, 300);
    return run;
  }

  function updateProjectTaskRunEvidence(state, runId, input) {
    migrateState(state);
    const run = state.projectTaskRuns.find((item) => item.id === clean(runId));
    if (!run) throw new Error("项目任务记录不存在");
    const data = obj(input);
    const cleanList = (value, label) => {
      const items = Array.isArray(value) ? value : [];
      const result = items.map((item) => clean(item)).filter(Boolean);
      if (result.length > 30 || result.some((item) => item.length > 500)) {
        throw new Error(label + "数量或长度超出限制");
      }
      return [...new Set(result)];
    };
    const files = cleanList(data.files, "文件路径");
    const changedFiles = cleanList(data.changedFiles, "变更文件");
    const commitSha = clean(data.commitSha);
    if (commitSha && !/^[a-f0-9]{7,40}$/i.test(commitSha)) {
      throw new Error("Git commit 必须是 7 至 40 位十六进制 SHA");
    }
    const branch = clean(data.branch);
    const note = clean(data.note);
    const workspacePath = clean(data.workspacePath);
    const verifiedFiles = cleanList(data.verifiedFiles, "已核验文件");
    const nativeGit = data.source === "native-git";
    const nativeFiles = data.source === "native-files";
    run.evidence = {
      files, changedFiles, verifiedFiles, commitSha: commitSha || null,
      branch: branch || null, workspacePath: workspacePath || null, note: note || null,
      recordedAt: new Date().toISOString(),
      verification: nativeGit
        ? "已通过桌面端原生 Git 命令读取；文件核验列表由本机文件系统读取（非签名证明）"
        : nativeFiles
          ? "已由桌面端原生文件系统读取所列文件；Git 分支与提交状态仍未自动验证"
          : "用户手动记录，未自动验证文件或 Git 工作区",
    };
    return run;
  }

  function getProjectTaskRuns(state, projectId, groupId = null) {
    if (!arr(state.projects).some((p) => p.id === projectId)) throw new Error("项目不存在");
    if (groupId && !arr(state.groups).some((g) => g.id === groupId && g.projectId === projectId)) {
      throw new Error("小组不存在或不属于当前项目");
    }
    return arr(state.projectTaskRuns).filter((run) =>
      run.projectId === projectId && (!groupId || run.groupId === groupId));
  }

  function removeAccountBindings(state, accountId) {
    for (const key of ["accessRoutes", "projectMembers", "sessions", "runtimeInstances"]) {
      state[key] = arr(state[key]).filter((item) =>
        item.accountId !== accountId && item.ownerAccountId !== accountId);
    }
    state.accounts = arr(state.accounts).filter((a) => a.id !== accountId);
  }

  const api = { SCHEMA_VERSION, migrateState, ensureModelVersion, linkModelToAccount, setProjectMemberModel, resolveProjectMemberBinding, createProject, createProjectGroup, createProjectRole, assignProjectMember, getProjectWorkspace, submitProjectArtifact, saveProjectKnowledge, restoreProjectKnowledgeVersion, getProjectKnowledge, publishProjectKnowledge, recordProjectTaskRun, updateProjectTaskRunEvidence, getProjectTaskRuns, shareProjectKnowledge, revokeProjectKnowledgeShare, removeAccountBindings };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.WorkbenchDomain = api;
})(typeof window !== "undefined" ? window : globalThis);
