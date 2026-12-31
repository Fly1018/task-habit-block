import assert from "node:assert/strict";
import test from "node:test";
import {applyPatch} from "../src/core/actions";
import {createData} from "../src/core/model";
import {createProject, milestoneProgress, normalizeProjectColor, normalizeProjectStatus, normalizeProjects, projectStats, taskProject} from "../src/core/projects";
import {defaultSettings, normalizeQuickAddInput, normalizeSettings} from "../src/core/settings";

const TODAY = "2026-12-28";

test("项目归一化：标题必填、颜色/状态兜底、里程碑清洗与数量上限", () => {
    const projects = normalizeProjects([
        {
            id: "prj_a",
            title: " 官网改版 ",
            description: "  重做首页与导航  ",
            color: "not-a-color",
            status: "unknown",
            due: "2027-01-15",
            createdAt: "2026-12-01",
            milestones: [
                {id: "m1", title: " 完成视觉稿 ", done: true, due: "2027-01-01"},
                {id: "m2", title: "", done: true},
                {id: "m1", title: "重复 ID 会重新生成", done: false, due: "bad-date"},
            ],
        },
        {id: "prj_a", title: "重复项目应丢弃"},
        {title: "没有 ID 也能生成"},
        {title: "   "},
        null,
    ], TODAY);

    assert.equal(projects.length, 2);
    assert.equal(projects[0].id, "prj_a");
    assert.equal(projects[0].title, "官网改版");
    assert.equal(projects[0].description, "重做首页与导航");
    assert.equal(projects[0].color, "indigo");
    assert.equal(projects[0].status, "active");
    assert.equal(projects[0].due, "2027-01-15");
    assert.equal(projects[0].milestones.length, 2);
    assert.equal(projects[0].milestones[0].title, "完成视觉稿");
    assert.equal(projects[0].milestones[0].done, true);
    assert.notEqual(projects[0].milestones[1].id, "m1");
    assert.equal(projects[0].milestones[1].due, undefined);
    assert.match(projects[1].id, /^prj_/);
    assert.equal(projects[1].createdAt, TODAY);
    assert.equal(normalizeProjectColor("rose"), "rose");
    assert.equal(normalizeProjectStatus("done"), "done");
});

test("创建项目：默认状态与里程碑进度", () => {
    const project = createProject({
        title: "年度体检",
        color: "teal",
        due: "2027-02-01",
        milestones: [{title: "预约", done: true}, {title: "完成检查", done: false}],
    }, TODAY, "prj_fixed");
    assert.equal(project.id, "prj_fixed");
    assert.equal(project.status, "active");
    assert.equal(project.createdAt, TODAY);
    assert.deepEqual(milestoneProgress(project), {done: 1, total: 2});
});

test("项目统计：任务完成率、逾期、预计耗时与专注统计", () => {
    const rows = [
        {id: "t1", data: createData("task", "已完成任务", TODAY, {projectId: "prj_a", estimate: 30, status: "done", pomodoros: 2, focusMinutes: 50})},
        {id: "t2", data: createData("task", "逾期待办", TODAY, {projectId: "prj_a", estimate: 60, due: "2026-12-20", priority: 3})},
        {id: "t3", data: createData("task", "未来待办", TODAY, {projectId: "prj_a", estimate: 15, due: "2027-01-03"})},
        {id: "t4", data: createData("task", "已取消", TODAY, {projectId: "prj_a", status: "cancelled"})},
        {id: "t5", data: createData("task", "别的项目", TODAY, {projectId: "prj_b"})},
        {id: "t6", data: createData("habit", "习惯不算项目任务", TODAY, {projectId: "prj_a"})},
    ];
    const stats = projectStats("prj_a", rows, TODAY);
    assert.equal(stats.total, 4);
    assert.equal(stats.done, 1);
    assert.equal(stats.open, 2);
    assert.equal(stats.cancelled, 1);
    assert.equal(stats.overdue, 1);
    assert.equal(stats.percent, 33);
    assert.equal(stats.estimateMinutes, 105);
    assert.equal(stats.openEstimateMinutes, 75);
    assert.equal(stats.pomodoros, 2);
    assert.equal(stats.focusMinutes, 50);
});

test("任务 projectId：applyPatch 关联/移出、切换习惯清理、快速新增输入保留", () => {
    const base = createData("task", "写方案", TODAY);
    const linked = applyPatch(base, {projectId: "prj_a"}, TODAY);
    assert.equal(linked.projectId, "prj_a");
    const trimmed = applyPatch(linked, {projectId: "  prj_b  "}, TODAY);
    assert.equal(trimmed.projectId, "prj_b");
    const cleared = applyPatch(trimmed, {projectId: null}, TODAY);
    assert.equal(cleared.projectId, undefined);

    const habit = normalizeSettings({}).projects;
    assert.deepEqual(habit, []);
    assert.deepEqual(defaultSettings().projects, []);

    const settings = normalizeSettings({
        projects: [{id: "prj_a", title: "项目 A"}, {title: ""}],
    });
    assert.equal(settings.projects.length, 1);
    assert.equal(settings.projects[0].title, "项目 A");

    const quick = normalizeQuickAddInput({kind: "task", title: "任务", projectId: "  prj_a  "});
    assert.equal(quick?.projectId, "prj_a");
    const quickHabit = normalizeQuickAddInput({kind: "habit", title: "习惯", projectId: "prj_a"});
    assert.equal(quickHabit?.projectId, undefined);
});

test("项目作为父任务：taskProject 只解析已归入项目的任务", () => {
    const projectA = createProject({title: "官网改版"}, TODAY, "prj_a");
    const projectB = createProject({title: "年度体检"}, TODAY, "prj_b");
    const projects = [projectA, projectB];
    const child = createData("task", "首页视觉设计", TODAY, {projectId: "prj_a"});
    assert.equal(taskProject(child, projects)?.id, "prj_a");
    assert.equal(taskProject(child, projects)?.title, "官网改版");
    assert.equal(taskProject(createData("task", "收件箱任务", TODAY), projects), undefined);
    assert.equal(taskProject(createData("task", "项目已删除", TODAY, {projectId: "prj_missing"}), projects), undefined);
    assert.equal(taskProject(createData("habit", "习惯不是子任务", TODAY, {projectId: "prj_a"}), projects), undefined);
});