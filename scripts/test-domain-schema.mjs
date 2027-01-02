import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const {
  migrateState, linkModelToAccount, setProjectMemberModel, resolveProjectMemberBinding, createProject, createProjectGroup, createProjectRole, assignProjectMember, getProjectWorkspace, submitProjectArtifact, saveProjectKnowledge, restoreProjectKnowledgeVersion, getProjectKnowledge, publishProjectKnowledge, recordProjectTaskRun, updateProjectTaskRunEvidence, getProjectTaskRuns, shareProjectKnowledge, revokeProjectKnowledgeShare, removeAccountBindings
} = require("../app/domain.js");

const legacy = {
  accounts: [
    { id: "a1", platform: "豆包", mode: "key", apiBase: "https://api.example.com/v1",
      model: "deepseek-v4", modelName: "DeepSeek V4", role: "分析师" },
    { id: "a2", platform: "WorkBuddy", mode: "web", model: "", role: "成员" }
  ],
  org: { id: "root", name: "总组", leaderId: "a1", memberIds: ["a1"], children: [] }
};
const state = migrateState(legacy);
assert.equal(state.schemaVersion, 1);
assert.equal(state.modelVersions.length, 1);
assert.equal(state.modelVersions[0].modelId, "deepseek-v4");
assert.equal(state.modelVersions[0].vendor, "unknown", "工作台名称不得被当成底层模型厂商");
assert.equal(state.accessRoutes.find(r => r.accountId === "a1").providerId, "豆包");
assert.equal(state.accessRoutes.find(r => r.accountId === "a2").modelVersionIds.length, 0,
  "未知底层模型不能根据 WorkBuddy 名称猜测");
assert.equal(state.projects.length, 1);
assert.equal(state.projectMembers.length, 1);
assert.equal(state.projectMembers[0].roleId != null, true);
assert.equal(state.groups.length, 1, "旧组织应迁移成项目小组");
assert.equal(state.channels.length, 2, "旧小组应保留群聊入口并增加项目总群");
assert.ok(state.channels.some(channel => channel.source === "project-overview" && !channel.groupId));

// 同一账号可以关联多个具体模型；同一模型可被多个账号使用。
const linked = linkModelToAccount(state, "a2", {
  vendor: "DeepSeek", modelId: "deepseek-v4", version: "v4",
  displayName: "DeepSeek V4", capabilities: ["推理"], source: "user-confirmed"
});
assert.equal(linked.model.vendor, "DeepSeek");
assert.equal(linked.account.modelVersionIds.length, 1);
linkModelToAccount(state, "a2", {
  vendor: "Alibaba", modelId: "qwen3-max", version: "qwen3-max",
  displayName: "Qwen3 Max", capabilities: ["长文本"], source: "user-confirmed"
});
assert.equal(linked.account.modelVersionIds.length, 2, "一个账号可以关联多个模型");
linkModelToAccount(state, "a1", {
  vendor: "DeepSeek", modelId: "deepseek-v4", version: "v4",
  displayName: "DeepSeek V4"
});
assert.equal(state.modelVersions.filter(m => m.modelId === "deepseek-v4" && m.vendor === "DeepSeek").length, 1);
assert.equal(state.accounts.find(a => a.id === "a1").modelVersionIds.length, 1,
  "用户确认底层型号后，应解除旧的未知型号绑定");
assert.equal(state.modelVersions.length, 3, "未确认厂商的旧档案、已确认型号和另一个型号应分别保留");
const memberForA1 = state.projectMembers.find(m => m.accountId === "a1");
assert.ok(memberForA1, "迁移应保留项目成员");
const a1ModelId = state.accounts.find(a => a.id === "a1").modelVersionIds[0];
setProjectMemberModel(state, memberForA1.id, a1ModelId);
assert.equal(memberForA1.modelVersionId, a1ModelId, "项目成员可以绑定账号已关联的具体模型");
const originalRouteId = memberForA1.accessRouteId;
assert.throws(() => setProjectMemberModel(state, memberForA1.id, a1ModelId, "route-does-not-exist"),
  /当前接入入口没有关联这个模型/,
  "用户明确指定的无效接入入口不得静默回退到默认入口");
assert.equal(memberForA1.accessRouteId, originalRouteId,
  "无效入口校验失败不得改变成员原有绑定");
const unenabledRoute = { id: "route-not-enabled-for-account", accountId: "a1", modelVersionIds: [a1ModelId] };
state.accessRoutes.push(unenabledRoute);
assert.throws(() => setProjectMemberModel(state, memberForA1.id, a1ModelId, unenabledRoute.id),
  /当前接入入口没有关联这个模型/,
  "即使路由记录存在，也必须属于账号已启用的接入入口");
assert.equal(memberForA1.accessRouteId, originalRouteId,
  "未启用入口不得覆盖成员原有绑定");
state.accessRoutes.pop();
const qwenModelId = state.modelVersions.find(m => m.modelId === "qwen3-max").id;
assert.throws(() => setProjectMemberModel(state, memberForA1.id, qwenModelId),
  /尚未关联到成员账号/, "成员不能选择其他账号的模型");

// 同一账号在同一小组担任多个职位时，不得静默取第一条成员记录。
const secondRole = { ...memberForA1, id: "member-a1-second-role", roleId: "role-reviewer", modelVersionId: null };
state.projectMembers.push(secondRole);
const ambiguous = resolveProjectMemberBinding(state, "a1", memberForA1.groupId);
assert.equal(ambiguous.status, "ambiguous");
assert.equal(ambiguous.modelVersionId, null);
state.projectMembers.pop();
assert.equal(resolveProjectMemberBinding(state, "a1", memberForA1.groupId).status, "unique");


const projectB = createProject(state, "独立项目 B");
const groupB = createProjectGroup(state, projectB.id, "研发组");
const roleB = createProjectRole(state, projectB.id, "架构师", "负责技术方案");
const memberB1 = assignProjectMember(state, projectB.id, groupB.id, "a1", roleB.id);
const memberB2 = assignProjectMember(state, projectB.id, groupB.id, "a1", roleB.id);
assert.notEqual(memberB1.id, memberB2.id, "同一账号可以建立独立职位实例");
setProjectMemberModel(state, memberB1.id, a1ModelId);
assert.equal(memberB1.modelVersionId, a1ModelId, "第一个职位可以单独绑定模型");
assert.equal(memberB2.modelVersionId, null, "同账号的第二个职位不能被第一个职位的模型设置覆盖");
assert.equal(resolveProjectMemberBinding(state, "a1", groupB.id, projectB.id).status, "ambiguous",
  "同组多职位必须保持身份区分，不能随意选择");
const workspaceB = getProjectWorkspace(state, projectB.id);
assert.equal(workspaceB.groups.length, 1);
assert.equal(workspaceB.members.length, 2);
assert.equal(workspaceB.channels.length, 2, "新项目应有项目总群和独立小组群聊");
assert.ok(workspaceB.channels.some(channel => channel.source === "project-overview" && !channel.groupId));
assert.equal(workspaceB.artifacts.length, 0);
const workspaceA = getProjectWorkspace(state, "project-default");
assert.equal(workspaceA.groups.some(g => g.id === groupB.id), false,
  "项目工作区不得混入其他项目的小组");
assert.equal(workspaceA.members.some(m => m.id === memberB1.id), false,
  "项目工作区不得混入其他项目的成员");
assert.equal(workspaceA.channels.some(c => c.projectId === projectB.id), false,
  "项目工作区不得混入其他项目的群聊");
assert.throws(() => createProjectGroup(state, "missing-project", "错误小组"), /项目不存在/);
assert.throws(() => assignProjectMember(state, "project-default", groupB.id, "a1", roleB.id),
  /小组不存在或不属于当前项目/);

const draftArtifact = { id: "artifact-b1", projectId: projectB.id, groupId: groupB.id,
  status: "draft", name: "研发组草稿", content: "仅限研发组" };
state.sharedArtifacts.push(draftArtifact);
assert.equal(getProjectWorkspace(state, projectB.id).pendingArtifacts.length, 1);
assert.equal(getProjectWorkspace(state, projectB.id).artifacts.length, 0,
  "草稿不得进入项目共享成果区");
assert.equal(getProjectWorkspace(state, "project-default").pendingArtifacts.length, 0,
  "其他项目不得看到该草稿");
assert.throws(() => submitProjectArtifact(state, draftArtifact.id, memberB1.id),
  /只有该小组的组长或负责人/,
  "普通职位不能正式提交成果");
const leadRole = createProjectRole(state, projectB.id, "组长", "正式提交本组成果");
const leadMember = assignProjectMember(state, projectB.id, groupB.id, "a2", leadRole.id);
submitProjectArtifact(state, draftArtifact.id, leadMember.id);
assert.equal(draftArtifact.status, "submitted");
assert.equal(getProjectWorkspace(state, projectB.id).artifacts.length, 1,
  "组长提交后成果才进入当前项目共享区");
assert.equal(getProjectWorkspace(state, "project-default").artifacts.length, 0,
  "正式成果仍然不能跨项目泄漏");

// 项目资料/记忆按项目与小组隔离；跨组共享必须由组长明确发布。
const privateKnowledge = saveProjectKnowledge(state, {
  projectId: projectB.id, groupId: groupB.id, access: "group",
  title: "研发组内部方案", content: "仅研发组可见", kind: "技术方案",
  source: "研发组讨论", confidence: "已验证", verification: "已验证",
  relatedTaskId: "task-b-1"
});
assert.equal(privateKnowledge.version, 1);
assert.equal(getProjectKnowledge(state, projectB.id, groupB.id).length, 1,
  "所属小组可以读取自己的内部资料");
assert.equal(getProjectKnowledge(state, projectB.id, null).length, 0,
  "项目总览不得读取未发布的小组内部资料");
assert.equal(getProjectKnowledge(state, "project-default", null).length, 0,
  "其他项目不得读取该资料");
assert.throws(() => saveProjectKnowledge(state, {
  projectId: projectB.id, groupId: memberForA1.groupId, access: "group",
  title: "错误归属", content: "不允许"
}), /小组不存在或不属于当前项目/);
assert.throws(() => saveProjectKnowledge(state, {
  projectId: projectB.id, groupId: groupB.id, access: "invalid",
  title: "错误权限", content: "不允许"
}), /资料访问范围无效/);
assert.throws(() => publishProjectKnowledge(state, privateKnowledge.id, memberB1.id),
  /只有该小组的组长或负责人/,
  "普通成员不能把小组内部资料提升为项目共享资料");
publishProjectKnowledge(state, privateKnowledge.id, leadMember.id);
assert.equal(privateKnowledge.access, "project");
assert.equal(getProjectKnowledge(state, projectB.id, null).length, 1,
  "组长发布后项目总群可读取正式共享资料");
assert.equal(getProjectKnowledge(state, projectB.id, groupB.id).length, 1);
assert.equal(getProjectKnowledge(state, "project-default", null).length, 0,
  "发布资料仍不得跨项目泄漏");
assert.throws(() => shareProjectKnowledge(state, privateKnowledge.id, "project-default", memberB1.id),
  /只有来源小组组长或项目负责人可以授权跨项目共享/,
  "普通成员不能跨项目授权资料");
const managerRole = createProjectRole(state, projectB.id, "项目经理", "管理项目级资料授权");
const managerMember = assignProjectMember(state, projectB.id, groupB.id, "a2", managerRole.id);
assert.throws(() => shareProjectKnowledge(state, privateKnowledge.id, "project-default", leadMember.id),
  /只有来源小组组长或项目负责人可以授权跨项目共享/,
  "资料发布为项目共享后，小组组长不能越权授权整个项目");
assert.equal(getProjectKnowledge(state, "project-default", null).some(x => x.id === privateKnowledge.id), false,
  "授权前目标项目不能直接读取来源资料");
const grant = shareProjectKnowledge(state, privateKnowledge.id, "project-default", managerMember.id);
assert.equal(grant.status, "active");
const crossProjectCopy = getProjectKnowledge(state, "project-default", null).find(x => x.shareGrantId === grant.id);
assert.equal(crossProjectCopy.sharedFromProjectId, projectB.id,
  "目标项目只能通过显式授权引用来源资料");
assert.throws(() => revokeProjectKnowledgeShare(state, grant.id, leadMember.id),
  /只有来源小组组长或项目负责人可以撤销跨项目共享/,
  "项目共享资料只能由项目负责人撤销跨项目授权");
revokeProjectKnowledgeShare(state, grant.id, managerMember.id);
assert.equal(getProjectKnowledge(state, "project-default", null).some(x => x.shareGrantId === grant.id), false,
  "撤销授权后目标项目立即失去资料读取权限");
const projectWideKnowledge = saveProjectKnowledge(state, {
  projectId: projectB.id, access: "project", title: "项目级决策",
  content: "所有小组可引用", kind: "决策", source: "项目负责人确认",
  confidence: "已验证", verification: "已验证"
});
assert.equal(getProjectKnowledge(state, projectB.id, null).some(x => x.id === projectWideKnowledge.id), true,
  "项目级资料应对项目总览可见");
assert.equal(getProjectKnowledge(state, projectB.id, groupB.id).some(x => x.id === projectWideKnowledge.id), true,
  "项目级资料应对项目内各小组可见");
assert.equal(getProjectKnowledge(state, "project-default", null).some(x => x.id === projectWideKnowledge.id), false,
  "项目级资料仍须严格隔离其他项目");
assert.throws(() => shareProjectKnowledge(state, projectWideKnowledge.id, "project-default", leadMember.id),
  /只有来源小组组长或项目负责人/,
  "仅有小组组长身份不能授权整个项目级资料");
const projectGrant = shareProjectKnowledge(state, projectWideKnowledge.id, "project-default", managerMember.id);
assert.equal(getProjectKnowledge(state, "project-default", null).some(x => x.shareGrantId === projectGrant.id), true,
  "项目负责人可以显式授权项目级资料");
revokeProjectKnowledgeShare(state, projectGrant.id, managerMember.id);

const taskRun = recordProjectTaskRun(state, {
  projectId: projectB.id, groupId: groupB.id, channelId: "channel-b",
  task: "验证项目任务历史", status: "partial", report: "有部分成果，待复核",
  memberIds: [memberB1.id], sourceArtifactIds: [draftArtifact.id]
});
assert.equal(getProjectTaskRuns(state, projectB.id, groupB.id)[0].id, taskRun.id,
  "本组可查看自己的任务记录");
assert.equal(getProjectTaskRuns(state, projectB.id, null).some(x => x.id === taskRun.id), true,
  "项目负责人可查看项目内任务记录");
assert.equal(getProjectTaskRuns(state, "project-default", null).some(x => x.id === taskRun.id), false,
  "任务记录不得跨项目泄漏");
const evidencedRun = updateProjectTaskRunEvidence(state, taskRun.id, {
  files: ["docs/交付说明.md", "src/main.rs"],
  changedFiles: ["src/main.rs"], commitSha: "a1b2c3d4e5f6789012345678901234567890abcd",
  branch: "feature/task-evidence", note: "文件与提交由执行者核对后记录"
});
assert.deepEqual(evidencedRun.evidence.files, ["docs/交付说明.md", "src/main.rs"]);
assert.equal(evidencedRun.evidence.commitSha, "a1b2c3d4e5f6789012345678901234567890abcd");
assert.equal(evidencedRun.evidence.verification, "用户手动记录，未自动验证文件或 Git 工作区",
  "不可把手动登记的路径或 commit 伪装成自动验证结果");
const nativeEvidence = updateProjectTaskRunEvidence(state, taskRun.id, {
  files: ["src/main.rs"], changedFiles: ["src/main.rs"], verifiedFiles: ["src/main.rs"],
  commitSha: "a1b2c3d4e5f6789012345678901234567890abcd",
  branch: "feature/task-evidence", workspacePath: "/workspace/project", source: "native-git"
});
assert.deepEqual(nativeEvidence.evidence.verifiedFiles, ["src/main.rs"]);
assert.equal(nativeEvidence.evidence.verification.includes("桌面端原生 Git 命令"), true,
  "桌面端读取的 Git 证据应与手动录入明确区分");
const nativeFileEvidence = updateProjectTaskRunEvidence(state, taskRun.id, {
  files: ["src/main.rs"], verifiedFiles: ["src/main.rs"],
  workspacePath: "/workspace/project", source: "native-files"
});
assert.equal(nativeFileEvidence.evidence.verification.includes("Git 分支与提交状态仍未自动验证"), true,
  "只读取文件时不能误报已读取 Git 分支和提交状态");
assert.throws(() => updateProjectTaskRunEvidence(state, taskRun.id, {
  commitSha: "not-a-real-sha"
}), /Git commit 必须是 7 至 40 位十六进制 SHA/);
assert.throws(() => updateProjectTaskRunEvidence(state, "missing-run", {}),
  /项目任务记录不存在/);
assert.throws(() => recordProjectTaskRun(state, {
  projectId: "project-default", groupId: groupB.id, task: "越权记录",
  status: "completed", report: "不允许"
}), /任务所属小组不存在或不属于当前项目/);
assert.throws(() => recordProjectTaskRun(state, {
  projectId: projectB.id, groupId: groupB.id, task: "错误状态",
  status: "unknown", report: "不允许"
}), /任务状态无效/);
const beforeKnowledgeVersion = privateKnowledge.version;
saveProjectKnowledge(state, {
  id: privateKnowledge.id, projectId: projectB.id, groupId: groupB.id,
  access: "project", title: "研发组内部方案", content: "更新后的正式方案",
  kind: "技术方案", confidence: "已验证", verification: "已验证"
});
assert.equal(privateKnowledge.version, beforeKnowledgeVersion + 1,
  "资料更新必须递增版本");
assert.equal(state.projectKnowledgeHistory.some(x => x.knowledgeId === privateKnowledge.id),
  true, "资料更新和发布必须保留历史版本");
assert.equal(state.projectKnowledgeHistory.some(x => x.knowledgeId === privateKnowledge.id && x.confidence === "已验证" && x.verification === "已验证"),
  true, "历史版本必须保留可信度和验证状态");
const revisionOne = state.projectKnowledgeHistory.find(x =>
  x.knowledgeId === privateKnowledge.id && x.version === 1);
assert.ok(revisionOne, "正式发布前的版本应保留可定位的历史记录");
const beforeRestoreVersion = privateKnowledge.version;
restoreProjectKnowledgeVersion(state, privateKnowledge.id, revisionOne.id);
assert.equal(privateKnowledge.version, beforeRestoreVersion + 1,
  "恢复历史版本必须生成新版本，而不是覆盖版本号");
assert.equal(privateKnowledge.content, revisionOne.content,
  "恢复操作应还原目标历史版本的资料内容");
assert.equal(privateKnowledge.access, "project",
  "恢复旧内容不得把当前项目共享范围降级成小组内部");
assert.equal(state.projectKnowledgeHistory.some(x =>
  x.knowledgeId === privateKnowledge.id && x.version === beforeRestoreVersion),
  true, "恢复前的当前内容也必须自动归档");
assert.throws(() => restoreProjectKnowledgeVersion(state, privateKnowledge.id, "missing-revision"),
  /历史版本不存在/,
  "不能恢复不存在或不属于该资料的历史版本");
assert.throws(() => saveProjectKnowledge(state, {
  id: privateKnowledge.id, projectId: "project-default", title: "跨项目覆盖", content: "不允许"
}), /资料不存在或不属于当前项目/);

removeAccountBindings(state, "a2");
assert.equal(state.accounts.some(a => a.id === "a2"), false);
assert.equal(state.accessRoutes.some(r => r.accountId === "a2"), false);
assert.equal(state.projectMembers.some(m => m.accountId === "a2"), false);

const twice = migrateState(state);
assert.equal(twice.modelVersions.length, 3, "迁移必须可重复执行且不制造重复模型");
console.log("domain schema tests passed");
