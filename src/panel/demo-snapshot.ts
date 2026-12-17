// SPDX-License-Identifier: Apache-2.0
// Worker answers captured from a real Orca + Resolflow session on 2026-12-15 (demo project
// "Orca Plugin Demo", Orca project resolflow-orca-plugin, Claude Code working on two tasks;
// local answers refreshed 2026-12-17 after the project was renamed in Orca). Used only by
// panel.check.ts to render README screenshots; the two test tasks pending cancellation are left out.
export const DEMO_SNAPSHOT: Record<string, unknown> = {
 "app.status": {
  "ok": true,
  "data": {
   "pluginVersion": "0.1.0",
   "host": {
    "api": {
     "major": 1,
     "minor": 10
    },
    "features": {
     "secretStore": "available",
     "listProjects": "available",
     "listWorkspaces": "available",
     "createWorktree": "available",
     "openWorkspace": "available",
     "launchAgent": "available",
     "resumeAgent": "available",
     "listAgents": "available",
     "focusTerminal": "available"
    },
    "secretProtection": "os-keyring"
   },
   "connection": {
    "state": "connected",
    "project": {
     "id": "a2b3ab62-ff4f-46eb-8568-e51b45f42b55",
     "name": "Orca Plugin Demo"
    },
    "credential": "keyring",
    "connectedAt": "2026-12-14T19:14:29.944Z",
    "verified": false
   }
  }
 },
 "connection.status": {
  "ok": true,
  "data": {
   "state": "connected",
   "project": {
    "id": "a2b3ab62-ff4f-46eb-8568-e51b45f42b55",
    "name": "Orca Plugin Demo"
   },
   "credential": "keyring",
   "connectedAt": "2026-12-14T19:14:29.944Z",
   "verified": false
  }
 },
 "tasks.list": {
  "ok": true,
  "data": {
   "tasks": [
    {
     "id": "ba52d047-be62-4a50-ac2a-e64769ea5938",
     "title": "Reject malformed JSON bodies with 400 instead of crashing",
     "status": "needs_review",
     "priority": "critical",
     "type": "bug",
     "todoCount": 2,
     "todosDone": 2,
     "dueDate": null
    },
    {
     "id": "79a13fae-5244-4e83-b979-0ae7d0262982",
     "title": "Document the HTTP API in the README",
     "status": "open",
     "priority": "low",
     "type": "improvement",
     "todoCount": 1,
     "todosDone": 0,
     "dueDate": null
    },
    {
     "id": "853b5d87-6b0e-4d0f-878c-516e684aebf0",
     "title": "Run tests in CI on every pull request",
     "status": "open",
     "priority": "medium",
     "type": "technical",
     "todoCount": 2,
     "todosDone": 0,
     "dueDate": null
    },
    {
     "id": "3ff82c26-5307-48e5-a78c-e62912bd3c7b",
     "title": "Split routing from request handlers",
     "status": "open",
     "priority": "low",
     "type": "technical",
     "todoCount": 2,
     "todosDone": 0,
     "dueDate": null
    },
    {
     "id": "812fe181-124f-4cb3-82bf-822a2480751b",
     "title": "Structured request logs",
     "status": "open",
     "priority": "low",
     "type": "improvement",
     "todoCount": 2,
     "todosDone": 0,
     "dueDate": null
    },
    {
     "id": "31d90910-466a-43cb-bd5a-5bf700ac14ec",
     "title": "Rate-limit link creation per client",
     "status": "open",
     "priority": "medium",
     "type": "improvement",
     "todoCount": 2,
     "todosDone": 0,
     "dueDate": null
    },
    {
     "id": "d6ba1040-2e1c-4a93-bc2e-b1d92b3bf714",
     "title": "Persist links to a JSON file",
     "status": "open",
     "priority": "medium",
     "type": "feature",
     "todoCount": 3,
     "todosDone": 0,
     "dueDate": null
    },
    {
     "id": "9f013b4d-af06-4ec7-8457-8d4f6add2c55",
     "title": "Add optional link expiry",
     "status": "open",
     "priority": "low",
     "type": "feature",
     "todoCount": 2,
     "todosDone": 0,
     "dueDate": null
    },
    {
     "id": "5ea05a43-906f-4fd8-9e78-bc7c762babac",
     "title": "Support custom aliases",
     "status": "open",
     "priority": "medium",
     "type": "feature",
     "todoCount": 3,
     "todosDone": 0,
     "dueDate": null
    },
    {
     "id": "b3db6623-04a6-4b87-9043-204e9f166398",
     "title": "Add a click stats endpoint",
     "status": "open",
     "priority": "medium",
     "type": "feature",
     "todoCount": 3,
     "todosDone": 0,
     "dueDate": null
    },
    {
     "id": "4ed57235-556a-4656-bc1d-0d5dc2fa62cb",
     "title": "Return a JSON 404 for unknown short codes",
     "status": "open",
     "priority": "medium",
     "type": "bug",
     "todoCount": 2,
     "todosDone": 0,
     "dueDate": null
    },
    {
     "id": "295b4d78-a2e5-43a3-8426-14067a77f6fc",
     "title": "Prevent duplicate short codes",
     "status": "open",
     "priority": "high",
     "type": "bug",
     "todoCount": 3,
     "todosDone": 0,
     "dueDate": null
    },
    {
     "id": "408540b7-b739-40cb-bd6c-d7e31885feab",
     "title": "Validate URLs before shortening",
     "status": "open",
     "priority": "high",
     "type": "feature",
     "todoCount": 3,
     "todosDone": 0,
     "dueDate": null
    }
   ],
   "nextCursor": null,
   "fetchedAt": 1797315064312,
   "stale": false
  }
 },
 "workspaces.choices": {
  "ok": true,
  "data": {
   "projects": [
    {
     "id": "5ed98488-7a48-41d5-b55e-9725732b235d",
     "name": "~",
     "kind": "folder"
    },
    {
     "id": "b5efcaec-4e81-4b38-8733-2a8e8e444b91",
     "name": "resolflow-orca-plugin",
     "kind": "git"
    }
   ],
   "excluded": 0,
   "truncated": false,
   "workspaces": [
    {
     "key": "w_55bf5c682de51491ea71b2ce2bffd669",
     "name": "~",
     "kind": "folder",
     "projectId": "5ed98488-7a48-41d5-b55e-9725732b235d",
     "projectName": "~",
     "branch": null,
     "boundTaskId": null
    },
    {
     "key": "w_8daf45fb8c0add1704310bdfcd840533",
     "name": "main",
     "kind": "worktree",
     "projectId": "b5efcaec-4e81-4b38-8733-2a8e8e444b91",
     "projectName": "resolflow-orca-plugin",
     "branch": "main",
     "boundTaskId": null
    },
    {
     "key": "w_4b3761cc8ff23795276750cde8fd1227",
     "name": "rf-3aceebe2",
     "kind": "worktree",
     "projectId": "b5efcaec-4e81-4b38-8733-2a8e8e444b91",
     "projectName": "resolflow-orca-plugin",
     "branch": "resolflow-dev/rf-3aceebe2",
     "boundTaskId": null
    },
    {
     "key": "w_0d26f40d3ee2ddb14e94fdaa3ae4524d",
     "name": "rf-408540b7",
     "kind": "worktree",
     "projectId": "b5efcaec-4e81-4b38-8733-2a8e8e444b91",
     "projectName": "resolflow-orca-plugin",
     "branch": "resolflow-dev/rf-408540b7",
     "boundTaskId": "408540b7-b739-40cb-bd6c-d7e31885feab"
    },
    {
     "key": "w_a1970bc74ae6c46fffca7b5a737fd603",
     "name": "rf-ba52d047",
     "kind": "worktree",
     "projectId": "b5efcaec-4e81-4b38-8733-2a8e8e444b91",
     "projectName": "resolflow-orca-plugin",
     "branch": "resolflow-dev/rf-ba52d047",
     "boundTaskId": "ba52d047-be62-4a50-ac2a-e64769ea5938"
    }
   ]
  }
 },
 "tasks.get:408540b7-b739-40cb-bd6c-d7e31885feab": {
  "ok": true,
  "data": {
   "task": {
    "id": "408540b7-b739-40cb-bd6c-d7e31885feab",
    "title": "Validate URLs before shortening",
    "status": "open",
    "priority": "high",
    "type": "feature",
    "todoCount": 3,
    "todosDone": 0,
    "dueDate": null,
    "playbook": {
     "name": "Feature",
     "state": "awaiting_review",
     "stage": {
      "number": 1,
      "of": 5,
      "name": "Spec",
      "performer": "coder",
      "gate": "member",
      "instructions": "Write a short spec: the problem, the change and the acceptance criteria. Hand it in as a note for the team to confirm.",
      "requiredEvidence": [
       "note"
      ],
      "missingEvidence": []
     },
     "stages": [
      {
       "name": "Spec",
       "current": true
      },
      {
       "name": "Build",
       "current": false
      },
      {
       "name": "Verify",
       "current": false
      },
      {
       "name": "Review",
       "current": false
      },
      {
       "name": "Release",
       "current": false
      }
     ],
     "returnedReason": null,
     "lastDecision": null,
     "delegatedTo": null
    },
    "description": "WHAT:\n- POST /links stores any string today, including javascript: and empty URLs.\n\nCHANGE:\n- Accept only absolute http(s) URLs up to 2048 characters.\n- Answer 400 with {\"error\":\"invalid_url\"} otherwise.\n\nFILES:\n- src/shortener.mjs\n- src/server.mjs\n- test/server.test.mjs\n\nACCEPTANCE:\n- javascript:, ftp:, relative and over-long URLs get 400; nothing is stored.",
    "milestone": null,
    "updatedAt": "2026-12-15T05:02:24.905Z",
    "blockedBy": [],
    "blocks": []
   },
   "link": "https://app.resolflow.ai/dashboard?utm_source=orca-connector&utm_medium=integration&utm_campaign=orca-launch",
   "deepLink": false,
   "projectId": "a2b3ab62-ff4f-46eb-8568-e51b45f42b55",
   "projectName": "Orca Plugin Demo",
   "fetchedAt": 1797315064864,
   "stale": false
  }
 },
 "binding.get:408540b7-b739-40cb-bd6c-d7e31885feab": {
  "ok": true,
  "data": {
   "taskId": "408540b7-b739-40cb-bd6c-d7e31885feab",
   "local": {
    "state": "waiting",
    "agent": "claude",
    "agentState": "done",
    "since": "2026-12-15T05:02:35.795Z",
    "canLaunch": false,
    "canFocus": true,
    "canResume": false
   },
   "binding": {
    "workspaceKey": "w_0d26f40d3ee2ddb14e94fdaa3ae4524d",
    "name": "rf-408540b7",
    "branch": "resolflow-dev/rf-408540b7",
    "projectName": "resolflow-orca-plugin",
    "origin": "plugin",
    "state": "linked",
    "linkedAt": "2026-12-15T05:01:56.020Z"
   },
   "operation": null
  }
 },
 "tasks.get:ba52d047-be62-4a50-ac2a-e64769ea5938": {
  "ok": true,
  "data": {
   "task": {
    "id": "ba52d047-be62-4a50-ac2a-e64769ea5938",
    "title": "Reject malformed JSON bodies with 400 instead of crashing",
    "status": "needs_review",
    "priority": "critical",
    "type": "bug",
    "todoCount": 2,
    "todosDone": 2,
    "dueDate": null,
    "playbook": null,
    "description": "WHAT:\n- POST /links with a body that is not JSON throws inside the request handler and takes the process down.\n\nCHANGE:\n- Catch parse errors and missing url field; answer 400 {\"error\":\"invalid_body\"}.\n\nFILES:\n- src/server.mjs\n- test/server.test.mjs\n\nACCEPTANCE:\n- curl -d 'oops' returns 400 and the server keeps serving.",
    "milestone": null,
    "updatedAt": "2026-12-15T05:03:55.735Z",
    "blockedBy": [],
    "blocks": []
   },
   "link": "https://app.resolflow.ai/dashboard?utm_source=orca-connector&utm_medium=integration&utm_campaign=orca-launch",
   "deepLink": false,
   "projectId": "a2b3ab62-ff4f-46eb-8568-e51b45f42b55",
   "projectName": "Orca Plugin Demo",
   "fetchedAt": 1797315065390,
   "stale": false
  }
 },
 "binding.get:ba52d047-be62-4a50-ac2a-e64769ea5938": {
  "ok": true,
  "data": {
   "taskId": "ba52d047-be62-4a50-ac2a-e64769ea5938",
   "local": {
    "state": "waiting",
    "agent": "claude",
    "agentState": "done",
    "since": "2026-12-15T05:04:05.409Z",
    "canLaunch": false,
    "canFocus": true,
    "canResume": false
   },
   "binding": {
    "workspaceKey": "w_a1970bc74ae6c46fffca7b5a737fd603",
    "name": "rf-ba52d047",
    "branch": "resolflow-dev/rf-ba52d047",
    "projectName": "resolflow-orca-plugin",
    "origin": "plugin",
    "state": "linked",
    "linkedAt": "2026-12-15T05:01:54.930Z"
   },
   "operation": null
  }
 }
}
