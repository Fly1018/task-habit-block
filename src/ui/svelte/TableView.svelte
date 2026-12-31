<script lang="ts">
import ProjectGroupHead from "./ProjectGroupHead.svelte";
import TableRow from "./TableRow.svelte";
import type {TaskTableModel} from "./viewModels";

interface Props {
    model: TaskTableModel;
}

let {model}: Props = $props();
</script>

<div class="thb-tablewrap">
    <table class="thb-ttable">
        <thead>
            <tr>
                {#each model.headers as header}
                    <th class={header.className}>{header.label}</th>
                {/each}
            </tr>
        </thead>
        <tbody>
            {#each model.entries as entry}
                {#if entry.type === "group"}
                    <tr class="thb-ttable__grouprow" data-group-key={entry.group.key}>
                        <td class="thb-ttable__groupcell" colspan={model.headers.length}>
                            <ProjectGroupHead group={entry.group} />
                        </td>
                    </tr>
                {:else}
                    <TableRow view={entry.view} />
                {/if}
            {/each}
        </tbody>
    </table>
</div>
