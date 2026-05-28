import type { ProjectDefinition } from '../types';

export const PROJECTS = [
  {
    "id": "portal",
    "name": "工具箱首页",
    "description": "公开工具入口页面，后续作为普通项目可选部署。",
    "directory": "projects/portal",
    "type": "portal",
    "targetName": "tools-portal"
  }
] as const satisfies ProjectDefinition[];
